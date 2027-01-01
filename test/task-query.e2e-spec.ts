import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { TasksService } from '../src/task/task.service';
import { UsersService } from '../src/users/users.service';
import { Role } from '../src/common/enums/role.enum';
import { TaskQueryDto } from '../src/common/dto/list-query.dto';

describe('HTTP QUERY /tasks', () => {
  let app: INestApplication;
  let tokens: Record<string, string>;
  const result = {
    data: [],
    meta: { limit: 20, hasMore: false, nextCursor: null },
  };
  const tasksService = { findAll: jest.fn().mockResolvedValue(result) };
  const accounts = [
    { id: 1, role: Role.ADMIN, isActive: true },
    { id: 2, role: Role.USER, isActive: true },
    { id: 3, role: Role.SUPER_ADMIN, isActive: true },
  ];
  const query = () => new request.Test(app.getHttpServer(), 'QUERY', '/tasks');

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          NODE_ENV: 'test',
          DB_HOST: '127.0.0.1',
          DB_PORT: '1',
          DB_USERNAME: 'test',
          DB_PASSWORD: 'test',
          DB_DATABASE: 'test',
          JWT_SECRET: 'a'.repeat(64),
          JWT_EXPIRES_IN_SECONDS: '3600',
        }),
      )
      .overrideProvider(DataSource)
      .useValue({
        isInitialized: false,
        options: { type: 'postgres' },
        entityMetadatas: [],
        manager: {},
        getRepository: () => ({}),
      })
      .overrideProvider(TasksService)
      .useValue(tasksService)
      .overrideProvider(UsersService)
      .useValue({
        findActiveById: async (id: number) =>
          accounts.find((account) => account.id === id),
      })
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    tokens = {};
    for (const account of accounts) {
      tokens[account.role] = await app
        .get(JwtService)
        .signAsync({ sub: String(account.id) });
    }
  });

  beforeEach(() => tasksService.findAll.mockClear());
  afterAll(async () => {
    await app?.close();
  });

  it('uses body filters, preserves false and advertises JSON support', async () => {
    const filters = {
      search: 'login',
      completed: false,
      userId: 12,
      before: 30,
      limit: 10,
    };
    const response = await query()
      .auth(tokens.ADMIN, { type: 'bearer' })
      .send(filters)
      .expect(200)
      .expect('Accept-Query', 'application/json')
      .expect('Cache-Control', 'no-store');
    expect(response.body).toEqual(result);
    expect(tasksService.findAll).toHaveBeenCalledWith(
      accounts[0],
      expect.objectContaining(filters),
    );
    expect(tasksService.findAll.mock.calls[0][1]).toBeInstanceOf(TaskQueryDto);
  });

  it('supports an explicit empty object with defaults and ignores URL filters', async () => {
    await new request.Test(
      app.getHttpServer(),
      'QUERY',
      '/tasks?completed=true',
    )
      .auth(tokens.ADMIN, { type: 'bearer' })
      .send({})
      .expect(200);
    expect(tasksService.findAll).toHaveBeenCalledWith(
      accounts[0],
      expect.objectContaining({ limit: 20 }),
    );
    expect(tasksService.findAll.mock.calls[0][1].completed).toBeUndefined();
  });

  it('requires authentication and rejects super admin task access', async () => {
    await query().send({}).expect(401);
    await query()
      .auth(tokens.SUPER_ADMIN, { type: 'bearer' })
      .send({})
      .expect(403);
    expect(tasksService.findAll).not.toHaveBeenCalled();
  });

  it('passes the authenticated regular user to the service for ownership checks', async () => {
    await query().auth(tokens.USER, { type: 'bearer' }).send({}).expect(200);
    expect(tasksService.findAll).toHaveBeenCalledWith(
      accounts[1],
      expect.any(TaskQueryDto),
    );
  });

  it('requires a JSON object and Content-Type and rejects unsupported media', async () => {
    await query().auth(tokens.ADMIN, { type: 'bearer' }).expect(400);
    await query()
      .auth(tokens.ADMIN, { type: 'bearer' })
      .send('{}')
      .unset('Content-Type')
      .expect(400);
    await query()
      .auth(tokens.ADMIN, { type: 'bearer' })
      .type('text')
      .send('{}')
      .expect(415)
      .expect('Accept-Query', 'application/json');
    await query().auth(tokens.ADMIN, { type: 'bearer' }).send([]).expect(400);
    await query()
      .auth(tokens.ADMIN, { type: 'bearer' })
      .type('json')
      .send('{"limit":')
      .expect(400);
    expect(tasksService.findAll).not.toHaveBeenCalled();
  });

  it.each([
    { limit: 101 },
    { completed: 'invalid' },
    { userId: -1 },
    { before: null },
    { unknown: true },
  ])('rejects invalid filters %j', async (body) => {
    await query().auth(tokens.ADMIN, { type: 'bearer' }).send(body).expect(400);
    expect(tasksService.findAll).not.toHaveBeenCalled();
  });

  it('allows browser preflight for QUERY', async () => {
    await request(app.getHttpServer())
      .options('/tasks')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'QUERY')
      .set('Access-Control-Request-Headers', 'authorization,content-type')
      .expect(204)
      .expect('Access-Control-Allow-Methods', /QUERY/)
      .expect('Access-Control-Allow-Origin', 'http://localhost:5173');
  });

  it('keeps GET search and documents the QUERY operation', async () => {
    await request(app.getHttpServer())
      .get('/tasks?completed=false')
      .auth(tokens.ADMIN, { type: 'bearer' })
      .expect(200)
      .expect('Accept-Query', 'application/json');
    const docs = await request(app.getHttpServer()).get('/docs').expect(200);
    expect(
      docs.body.paths['/tasks']['x-oai-additionalOperations'].QUERY.requestBody
        .required,
    ).toBe(true);
  });
});
