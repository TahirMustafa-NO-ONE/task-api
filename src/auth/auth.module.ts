import { Module } from '@nestjs/common';

import { ConfigModule, ConfigService } from '@nestjs/config';

import { APP_GUARD } from '@nestjs/core';

import { JwtModule } from '@nestjs/jwt';

import { PassportModule } from '@nestjs/passport';

import { UsersModule } from '../users/users.module';

import { AuthController } from './auth.controller';

import { AuthService } from './auth.service';
import { DevelopmentSuperAdminService } from './development-super-admin.service';

import { JwtStrategy } from './strategies/jwt.strategy';

import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

import {
  getJwtSecret,
  getJwtExpiry,
  JWT_ISSUER,
  JWT_AUDIENCE,
} from './jwt.config';

@Module({
  imports: [
    ConfigModule,
    UsersModule,

    PassportModule.register({
      defaultStrategy: 'jwt',
      session: false,
    }),

    JwtModule.registerAsync({
      imports: [ConfigModule],

      inject: [ConfigService],

      useFactory: (configService: ConfigService) => ({
        secret: getJwtSecret(configService),

        signOptions: {
          expiresIn: getJwtExpiry(configService),
          algorithm: 'HS256',
          issuer: JWT_ISSUER,
          audience: JWT_AUDIENCE,
        },
      }),
    }),
  ],

  controllers: [AuthController],

  providers: [
    DevelopmentSuperAdminService,
    AuthService,
    JwtStrategy,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],

  exports: [AuthService],
})
export class AuthModule {}
