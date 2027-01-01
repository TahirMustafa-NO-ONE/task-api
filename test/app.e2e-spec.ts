import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('Development super admin with unavailable Postgres (e2e)', () => {
  let app: INestApplication<App>;
  const credentials = {
    email: 'superadmin@example.com',
    password: 'offline-demo-test-password',
  };

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          NODE_ENV: 'development',
          DB_HOST: '127.0.0.1',
          DB_PORT: '1',
          DB_USERNAME: 'offline_test',
          DB_PASSWORD: 'offline_test',
          DB_DATABASE: 'offline_test',
          JWT_SECRET: 'a'.repeat(64),
          JWT_EXPIRES_IN_SECONDS: '3600',
          SUPER_ADMIN_NAME: 'Demo Super Admin',
          SUPER_ADMIN_EMAIL: credentials.email,
          SUPER_ADMIN_PASSWORD: credentials.password,
        }),
      )
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  it('starts without a database and supports login followed by /auth/me', async () => {
    const dataSource = app.get(DataSource);
    const initialize = jest.spyOn(dataSource, 'initialize');
    try {
      expect(dataSource.isInitialized).toBe(false);
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ ...credentials, email: ' SUPERADMIN@example.com ' })
        .expect(200);
      const body = login.body as { accessToken: string; tokenType: string };
      expect(body.tokenType).toBe('Bearer');
      expect(body.accessToken).toEqual(expect.any(String));

      const profile = await request(app.getHttpServer())
        .get('/auth/me')
        .auth(body.accessToken, { type: 'bearer' })
        .expect(200);
      expect(profile.body).toMatchObject({
        id: 0,
        name: 'Demo Super Admin',
        email: credentials.email,
        role: 'SUPER_ADMIN',
        isActive: true,
      });
      expect(profile.body).not.toHaveProperty('password');
      expect(initialize).not.toHaveBeenCalled();

      // A failed database request must not break the independent login path.
      await request(app.getHttpServer())
        .get('/users')
        .auth(body.accessToken, { type: 'bearer' })
        .expect(503);
      await request(app.getHttpServer())
        .get('/auth/me')
        .auth(body.accessToken, { type: 'bearer' })
        .expect(200);
    } finally {
      initialize.mockRestore();
    }
  });

  it('rejects incorrect super admin credentials', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ ...credentials, password: 'wrong-password' })
      .expect(401);
  });

  it('does not authenticate other users with the super admin password', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ ...credentials, email: 'user@example.com' })
      .expect(503);
  });

  it('keeps profile access protected and rejects expired or invalid tokens', async () => {
    await request(app.getHttpServer()).get('/auth/me').expect(401);
    await request(app.getHttpServer())
      .get('/auth/me')
      .auth('invalid-token', { type: 'bearer' })
      .expect(401);
    const expired = await app.get(JwtService).signAsync(
      {
        sub: 'development-super-admin',
        email: credentials.email,
      },
      { expiresIn: -1 },
    );
    await request(app.getHttpServer())
      .get('/auth/me')
      .auth(expired, { type: 'bearer' })
      .expect(401);
  });

  it('still validates the login request body', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: credentials.email })
      .expect(400);
  });

  afterAll(async () => {
    await app?.close();
  });
});
