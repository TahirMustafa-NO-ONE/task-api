import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import {
  DevelopmentSuperAdminService,
  DEVELOPMENT_SUPER_ADMIN_SUBJECT,
} from './development-super-admin.service';

describe('AuthService', () => {
  let service: AuthService;
  let settings: Record<string, string>;
  const usersService = { findByEmailWithPassword: jest.fn() };
  const jwtService = { signAsync: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    settings = {
      NODE_ENV: 'development',
      SUPER_ADMIN_NAME: 'Demo Super Admin',
      SUPER_ADMIN_EMAIL: ' SuperAdmin@example.com ',
      SUPER_ADMIN_PASSWORD: 'demo-test-password',
    };
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        DevelopmentSuperAdminService,
        { provide: ConfigService, useValue: new ConfigService(settings) },
        { provide: UsersService, useValue: usersService },
        { provide: JwtService, useValue: jwtService },
      ],
    }).compile();
    service = module.get(AuthService);
    jwtService.signAsync.mockResolvedValue('signed-token');
  });

  it('logs in the configured super admin without consulting the database', async () => {
    usersService.findByEmailWithPassword.mockRejectedValue(
      new Error('offline'),
    );
    await expect(
      service.login({
        email: 'SUPERADMIN@example.com',
        password: settings.SUPER_ADMIN_PASSWORD,
      }),
    ).resolves.toEqual({ accessToken: 'signed-token', tokenType: 'Bearer' });
    expect(usersService.findByEmailWithPassword).not.toHaveBeenCalled();
    expect(jwtService.signAsync).toHaveBeenCalledWith({
      sub: DEVELOPMENT_SUPER_ADMIN_SUBJECT,
      email: 'superadmin@example.com',
    });
  });

  it.each(['incorrect-password', 'x'.repeat(73), 'é'.repeat(37)])(
    'rejects invalid super admin passwords without a database fallback (%s)',
    async (password) => {
      await expect(
        service.login({ email: 'superadmin@example.com', password }),
      ).rejects.toThrow(UnauthorizedException);
      expect(usersService.findByEmailWithPassword).not.toHaveBeenCalled();
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    },
  );

  it.each(['production', 'test', 'staging', ''])(
    '%s cannot use environment login',
    async (environment) => {
      settings.NODE_ENV = environment;
      usersService.findByEmailWithPassword.mockResolvedValue(null);
      await expect(
        service.login({
          email: 'superadmin@example.com',
          password: settings.SUPER_ADMIN_PASSWORD,
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(usersService.findByEmailWithPassword).toHaveBeenCalled();
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    },
  );

  it.each(['SUPER_ADMIN_EMAIL', 'SUPER_ADMIN_PASSWORD'])(
    'does not enable environment login when %s is empty',
    async (key) => {
      settings[key] = '';
      usersService.findByEmailWithPassword.mockResolvedValue(null);
      await expect(
        service.login({
          email: 'superadmin@example.com',
          password: 'demo-test-password',
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    },
  );

  it('keeps database login for ordinary users', async () => {
    usersService.findByEmailWithPassword.mockResolvedValue({
      id: 42,
      isActive: true,
      password: await bcrypt.hash('user-password', 4),
    });
    await expect(
      service.login({
        email: 'user@example.com',
        password: 'user-password',
      }),
    ).resolves.toEqual({ accessToken: 'signed-token', tokenType: 'Bearer' });
    expect(jwtService.signAsync).toHaveBeenCalledWith({ sub: '42' });
  });

  it('does not grant an ordinary user access when the database is down', async () => {
    usersService.findByEmailWithPassword.mockRejectedValue(
      new Error('offline'),
    );
    await expect(
      service.login({
        email: 'user@example.com',
        password: settings.SUPER_ADMIN_PASSWORD,
      }),
    ).rejects.toThrow('offline');
    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });

  it('rejects inactive database users', async () => {
    usersService.findByEmailWithPassword.mockResolvedValue({
      id: 42,
      isActive: false,
    });
    await expect(
      service.login({ email: 'user@example.com', password: 'user-password' }),
    ).rejects.toThrow(UnauthorizedException);
    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });
});
