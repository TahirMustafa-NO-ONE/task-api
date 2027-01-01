import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { UsersService } from '../../users/users.service';
import { Role } from '../../common/enums/role.enum';
import {
  DevelopmentSuperAdminService,
  DEVELOPMENT_SUPER_ADMIN_SUBJECT,
} from '../development-super-admin.service';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  let settings: Record<string, string>;
  const usersService = { findActiveById: jest.fn() };
  const payload = {
    sub: DEVELOPMENT_SUPER_ADMIN_SUBJECT,
    email: 'superadmin@example.com',
    iat: 1,
    exp: 9999999999,
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    settings = {
      NODE_ENV: 'development',
      JWT_SECRET: 'a'.repeat(64),
      SUPER_ADMIN_NAME: 'Demo Super Admin',
      SUPER_ADMIN_EMAIL: 'superadmin@example.com',
      SUPER_ADMIN_PASSWORD: 'test-password',
    };
    const module = await Test.createTestingModule({
      providers: [
        JwtStrategy,
        DevelopmentSuperAdminService,
        { provide: ConfigService, useValue: new ConfigService(settings) },
        { provide: UsersService, useValue: usersService },
      ],
    }).compile();
    strategy = module.get(JwtStrategy);
  });

  it('resolves a development super admin token without a database lookup', async () => {
    usersService.findActiveById.mockRejectedValue(new Error('offline'));
    const user = await strategy.validate(payload);
    expect(user).toMatchObject({
      id: 0,
      email: payload.email,
      role: Role.SUPER_ADMIN,
      isActive: true,
    });
    expect(user).not.toHaveProperty('password');
    expect(usersService.findActiveById).not.toHaveBeenCalled();
  });

  it.each(['production', 'test', 'staging', ''])(
    'rejects development tokens in %s',
    async (environment) => {
      settings.NODE_ENV = environment;
      await expect(strategy.validate(payload)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(usersService.findActiveById).not.toHaveBeenCalled();
    },
  );

  it('rejects a token when its configured account has changed', async () => {
    settings.SUPER_ADMIN_EMAIL = 'replacement@example.com';
    await expect(strategy.validate(payload)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a token when super admin credentials have been removed', async () => {
    settings.SUPER_ADMIN_PASSWORD = '';
    await expect(strategy.validate(payload)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it.each(['0', '-1', '2147483648', '1.5', 'admin'])(
    'rejects invalid database subject %s',
    async (sub) => {
      await expect(strategy.validate({ ...payload, sub })).rejects.toThrow(
        UnauthorizedException,
      );
      expect(usersService.findActiveById).not.toHaveBeenCalled();
    },
  );

  it('still loads numeric token subjects from the database', async () => {
    const user = { id: 42, role: Role.USER };
    usersService.findActiveById.mockResolvedValue(user);
    await expect(strategy.validate({ ...payload, sub: '42' })).resolves.toBe(
      user,
    );
    expect(usersService.findActiveById).toHaveBeenCalledWith(42);
  });

  it('rejects database tokens for unavailable users', async () => {
    usersService.findActiveById.mockResolvedValue(null);
    await expect(strategy.validate({ ...payload, sub: '42' })).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
