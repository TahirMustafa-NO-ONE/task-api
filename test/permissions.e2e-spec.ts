import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, type QueryRunner, type Repository } from 'typeorm';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { getDatabaseOptions } from '../src/database/database.config';
import { User } from '../src/users/entities/user.entity';
import { Task } from '../src/task/entities/task.entity';
import { Role } from '../src/common/enums/role.enum';

const databaseSuite =
  process.env.RUN_DATABASE_E2E === 'true' ? describe : describe.skip;

// Uses only fixture rows inside a transaction which is always rolled back.
// Run after migration:run with RUN_DATABASE_E2E=true.
databaseSuite('Role hierarchy and task API against PostgreSQL', () => {
  let app: INestApplication;
  let source: DataSource;
  let runner: QueryRunner;
  let users: Repository<User>;
  let admin: User;
  let otherAdmin: User;
  let user: User;
  let otherUser: User;
  let superAdmin: User;
  let tokens: Record<string, string>;
  const suffix = randomUUID();
  const password = 'integration-password-123';

  beforeAll(async () => {
    const options = getDatabaseOptions(new ConfigService());
    if (options.type !== 'postgres')
      throw new Error('Integration tests require PostgreSQL');
    source = new DataSource({ ...options, connectTimeoutMS: 3000 });
    await source.initialize();
    runner = source.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    users = runner.manager.getRepository(User);
    const make = (name: string, role: Role) =>
      users.save(
        users.create({
          name,
          role,
          email: name + '-' + suffix + '@example.com',
          password: 'not-exposed-to-api',
          isActive: true,
        }),
      );
    superAdmin = await make('super', Role.SUPER_ADMIN);
    admin = await make('admin', Role.ADMIN);
    otherAdmin = await make('admin2', Role.ADMIN);
    user = await make('user', Role.USER);
    otherUser = await make('user2', Role.USER);
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DataSource)
      .useValue({
        isInitialized: true,
        manager: runner.manager,
        getRepository: runner.manager.getRepository.bind(runner.manager),
        query: runner.query.bind(runner),
        destroy: async () => undefined,
      })
      .overrideProvider(getRepositoryToken(User))
      .useValue(users)
      .overrideProvider(getRepositoryToken(Task))
      .useValue(runner.manager.getRepository(Task))
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    const jwt = app.get(JwtService);
    tokens = {};
    for (const [name, account] of Object.entries({
      superAdmin,
      admin,
      user,
      otherUser,
    })) {
      tokens[name] = await jwt.signAsync({ sub: String(account.id) });
    }
  }, 30000);

  beforeEach(async () => {
    await runner.query('SAVEPOINT api_test');
  });

  afterEach(async () => {
    await runner.query('ROLLBACK TO SAVEPOINT api_test');
    await runner.query('RELEASE SAVEPOINT api_test');
  });

  afterAll(async () => {
    await app?.close();
    if (runner?.isTransactionActive) await runner.rollbackTransaction();
    await runner?.release();
    if (source?.isInitialized) await source.destroy();
  });

  it('exposes health, OpenAPI and browser CORS', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);
    await request(app.getHttpServer()).get('/ready').expect(200);
    const docs = await request(app.getHttpServer()).get('/docs').expect(200);
    expect(docs.body.paths['/tasks'].get.summary).toContain('assigned tasks');
    await request(app.getHttpServer())
      .options('/tasks')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type')
      .expect('Access-Control-Allow-Origin', 'http://localhost:5173')
      .expect(204);
    const denied = await request(app.getHttpServer())
      .options('/tasks')
      .set('Origin', 'https://untrusted.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('requires authentication and keeps task creation admin-only', async () => {
    await request(app.getHttpServer()).get('/tasks').expect(401);
    await request(app.getHttpServer())
      .get('/tasks')
      .auth(tokens.superAdmin, { type: 'bearer' })
      .expect(403);
    for (const role of ['user', 'superAdmin']) {
      await request(app.getHttpServer())
        .post('/tasks')
        .auth(tokens[role], { type: 'bearer' })
        .send({ title: 'Denied task', userId: user.id })
        .expect(403);
    }
  });

  it('restricts management lists and rejects cross-role account changes', async () => {
    for (const [actor, expected] of [
      ['admin', Role.USER],
      ['superAdmin', Role.ADMIN],
    ]) {
      const response = await request(app.getHttpServer())
        .get('/users?limit=100')
        .auth(tokens[actor], { type: 'bearer' })
        .expect(200);
      expect(
        response.body.data.every((row: User) => row.role === expected),
      ).toBe(true);
      expect(JSON.stringify(response.body)).not.toContain('not-exposed-to-api');
    }
    for (const [actor, target] of [
      ['admin', otherAdmin.id],
      ['superAdmin', user.id],
    ] as const) {
      await request(app.getHttpServer())
        .get('/users/' + target)
        .auth(tokens[actor], { type: 'bearer' })
        .expect(404);
      await request(app.getHttpServer())
        .patch('/users/' + target)
        .auth(tokens[actor], { type: 'bearer' })
        .send({ name: 'Forbidden' })
        .expect(404);
      await request(app.getHttpServer())
        .delete('/users/' + target)
        .auth(tokens[actor], { type: 'bearer' })
        .expect(404);
    }
    await request(app.getHttpServer())
      .get('/users')
      .auth(tokens.user, { type: 'bearer' })
      .expect(403);
  });

  it('allows own profile updates and rejects privilege injection and nulls', async () => {
    await request(app.getHttpServer())
      .patch('/users/me')
      .auth(tokens.user, { type: 'bearer' })
      .send({ name: 'Updated User' })
      .expect(200);
    for (const body of [
      { role: Role.ADMIN },
      { isActive: false },
      { name: null },
      {},
    ]) {
      await request(app.getHttpServer())
        .patch('/users/me')
        .auth(tokens.user, { type: 'bearer' })
        .send(body)
        .expect(400);
    }
    await request(app.getHttpServer())
      .patch('/users/' + otherUser.id)
      .auth(tokens.user, { type: 'bearer' })
      .send({ name: 'Denied' })
      .expect(403);
  });

  it('lets only super admin create admins; rejects public role injection', async () => {
    const dto = {
      name: 'New Admin',
      email: 'created-' + suffix + '@example.com',
      password,
    };
    await request(app.getHttpServer())
      .post('/users/admins')
      .auth(tokens.admin, { type: 'bearer' })
      .send(dto)
      .expect(403);
    const response = await request(app.getHttpServer())
      .post('/users/admins')
      .auth(tokens.superAdmin, { type: 'bearer' })
      .send(dto)
      .expect(201);
    expect(response.body.role).toBe(Role.ADMIN);
    expect(response.body.password).toBeUndefined();
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: dto.email, password })
      .expect(200);
    await request(app.getHttpServer())
      .get('/auth/me')
      .auth(login.body.accessToken, { type: 'bearer' })
      .expect(200)
      .expect((profile) => expect(profile.body.role).toBe(Role.ADMIN));
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: dto.email, password: 'incorrect-password' })
      .expect(401);
    await request(app.getHttpServer())
      .post('/users')
      .send({ ...dto, role: Role.SUPER_ADMIN })
      .expect(400);
    await request(app.getHttpServer())
      .post('/users/admins')
      .auth(tokens.superAdmin, { type: 'bearer' })
      .send(dto)
      .expect(409);
  });

  it('allows users to read only assigned tasks through GET and QUERY', async () => {
    const title = 'User-access-' + suffix;
    const create = (owner: User, label: string) =>
      request(app.getHttpServer())
        .post('/tasks')
        .auth(tokens.admin, { type: 'bearer' })
        .send({ title: title + label, userId: owner.id })
        .expect(201);
    const first = await create(user, '-first');
    const second = await create(user, '-second');
    const foreign = await create(otherUser, '-foreign');
    const ownList = await request(app.getHttpServer())
      .get('/tasks')
      .query({ search: title, limit: 1 })
      .auth(tokens.user, { type: 'bearer' })
      .expect(200);
    expect(ownList.body.data.map((task: Task) => task.id)).toEqual([
      second.body.id,
    ]);
    expect(ownList.body.meta.hasMore).toBe(true);
    const next = await new request.Test(app.getHttpServer(), 'QUERY', '/tasks')
      .auth(tokens.user, { type: 'bearer' })
      .send({ search: title, limit: 1, before: ownList.body.meta.nextCursor })
      .expect(200);
    expect(next.body.data.map((task: Task) => task.id)).toEqual([
      first.body.id,
    ]);
    expect(next.body.meta.hasMore).toBe(false);
    await request(app.getHttpServer())
      .get('/tasks/' + first.body.id)
      .auth(tokens.user, { type: 'bearer' })
      .expect(200);
    await request(app.getHttpServer())
      .get('/tasks/' + foreign.body.id)
      .auth(tokens.user, { type: 'bearer' })
      .expect(404);
    await request(app.getHttpServer())
      .get('/tasks')
      .query({ userId: otherUser.id })
      .auth(tokens.user, { type: 'bearer' })
      .expect(403);
    await new request.Test(app.getHttpServer(), 'QUERY', '/tasks')
      .auth(tokens.user, { type: 'bearer' })
      .send({ userId: otherUser.id })
      .expect(403);
    for (const id of [first.body.id, foreign.body.id]) {
      await request(app.getHttpServer())
        .patch('/tasks/' + id)
        .auth(tokens.user, { type: 'bearer' })
        .send({ completed: true })
        .expect(403);
      await request(app.getHttpServer())
        .delete('/tasks/' + id)
        .auth(tokens.user, { type: 'bearer' })
        .expect(403);
    }
    await request(app.getHttpServer())
      .patch('/tasks/' + first.body.id)
      .auth(tokens.admin, { type: 'bearer' })
      .send({ userId: otherUser.id })
      .expect(200);
    await request(app.getHttpServer())
      .get('/tasks/' + first.body.id)
      .auth(tokens.user, { type: 'bearer' })
      .expect(404);
    await request(app.getHttpServer())
      .get('/tasks/' + first.body.id)
      .auth(tokens.otherUser, { type: 'bearer' })
      .expect(200);
  });

  it('creates, filters, pages, reassigns, updates and deletes tasks', async () => {
    const title = 'Integration-' + suffix;
    const create = (suffixText: string) =>
      request(app.getHttpServer())
        .post('/tasks')
        .auth(tokens.admin, { type: 'bearer' })
        .send({ title: title + suffixText, userId: user.id });
    const first = await create('-first').expect(201);
    const second = await create('-second').expect(201);
    expect(first.body.userId).toBe(user.id);
    const list = await request(app.getHttpServer())
      .get('/tasks')
      .query({ search: title, userId: user.id, completed: false, limit: 1 })
      .auth(tokens.admin, { type: 'bearer' })
      .expect(200);
    expect(list.body.data[0].id).toBe(second.body.id);
    expect(list.body.meta.hasMore).toBe(true);
    const filters = {
      search: title,
      userId: user.id,
      completed: false,
      limit: 1,
    };
    const countBefore = await runner.manager
      .getRepository(Task)
      .countBy({ userId: user.id });
    for (let attempt = 0; attempt < 2; attempt++) {
      const queried = await new request.Test(
        app.getHttpServer(),
        'QUERY',
        '/tasks',
      )
        .auth(tokens.admin, { type: 'bearer' })
        .send(filters)
        .expect(200);
      expect(queried.body).toEqual(list.body);
    }
    expect(
      await runner.manager.getRepository(Task).countBy({ userId: user.id }),
    ).toBe(countBefore);
    const next = await request(app.getHttpServer())
      .get('/tasks')
      .query({ search: title, before: list.body.meta.nextCursor, limit: 1 })
      .auth(tokens.admin, { type: 'bearer' })
      .expect(200);
    expect(next.body.data[0].id).toBe(first.body.id);
    const updated = await request(app.getHttpServer())
      .patch('/tasks/' + first.body.id)
      .auth(tokens.admin, { type: 'bearer' })
      .send({ completed: true, description: null, userId: otherUser.id })
      .expect(200);
    expect(updated.body).toMatchObject({
      completed: true,
      userId: otherUser.id,
      description: null,
    });
    await request(app.getHttpServer())
      .delete('/tasks/' + first.body.id)
      .auth(tokens.admin, { type: 'bearer' })
      .expect(204);
    await request(app.getHttpServer())
      .get('/tasks/' + first.body.id)
      .auth(tokens.admin, { type: 'bearer' })
      .expect(404);
  });

  it('validates task owners, booleans, pagination and IDs', async () => {
    for (const body of [
      { title: 'Missing owner' },
      { title: 'Admin owner', userId: admin.id },
      { title: 'Null owner', userId: null },
    ]) {
      await request(app.getHttpServer())
        .post('/tasks')
        .auth(tokens.admin, { type: 'bearer' })
        .send(body)
        .expect(400);
    }
    for (const query of [
      'limit=101',
      'completed=wrong',
      'userId=-1',
      'before=0',
      'unknown=field',
    ]) {
      await request(app.getHttpServer())
        .get('/tasks?' + query)
        .auth(tokens.admin, { type: 'bearer' })
        .expect(400);
    }
    for (const id of ['0', '-1', '2147483648', 'NaN']) {
      await request(app.getHttpServer())
        .get('/tasks/' + id)
        .auth(tokens.admin, { type: 'bearer' })
        .expect(400);
    }
  });

  it('applies disabled accounts and role changes to existing tokens', async () => {
    await request(app.getHttpServer())
      .patch('/users/' + user.id)
      .auth(tokens.admin, { type: 'bearer' })
      .send({ isActive: false })
      .expect(200);
    await request(app.getHttpServer())
      .get('/users/me')
      .auth(tokens.user, { type: 'bearer' })
      .expect(401);
    await request(app.getHttpServer())
      .patch('/users/' + user.id)
      .auth(tokens.admin, { type: 'bearer' })
      .send({ isActive: true })
      .expect(200);
    await request(app.getHttpServer())
      .patch('/users/' + admin.id)
      .auth(tokens.superAdmin, { type: 'bearer' })
      .send({ isActive: false })
      .expect(200);
    await request(app.getHttpServer())
      .get('/tasks')
      .auth(tokens.admin, { type: 'bearer' })
      .expect(401);
    await users.update(admin.id, { isActive: true, role: Role.USER });
    await request(app.getHttpServer())
      .get('/tasks')
      .auth(tokens.admin, { type: 'bearer' })
      .expect(200)
      .expect((response) => expect(response.body.data).toEqual([]));
    await request(app.getHttpServer())
      .post('/tasks')
      .auth(tokens.admin, { type: 'bearer' })
      .send({ title: 'Denied after demotion', userId: user.id })
      .expect(403);
    await users.update(admin.id, { role: Role.ADMIN });
  });
});
