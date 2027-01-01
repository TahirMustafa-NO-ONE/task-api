import { Injectable, UnauthorizedException } from '@nestjs/common';

import { ConfigService } from '@nestjs/config';

import { PassportStrategy } from '@nestjs/passport';

import { ExtractJwt, Strategy } from 'passport-jwt';

import { UsersService } from '../../users/users.service';

import { getJwtSecret, JWT_ISSUER, JWT_AUDIENCE } from '../jwt.config';

import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import {
  DevelopmentSuperAdminService,
  DEVELOPMENT_SUPER_ADMIN_SUBJECT,
} from '../development-super-admin.service';

interface JwtPayload {
  sub: string;
  iat: number;
  exp: number;
  email?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly developmentSuperAdmin: DevelopmentSuperAdminService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),

      ignoreExpiration: false,

      secretOrKey: getJwtSecret(configService),

      algorithms: ['HS256'],

      issuer: JWT_ISSUER,

      audience: JWT_AUDIENCE,
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    if (typeof payload?.sub !== 'string' || typeof payload.exp !== 'number') {
      throw new UnauthorizedException('Invalid access token');
    }

    if (payload.sub === DEVELOPMENT_SUPER_ADMIN_SUBJECT) {
      const user = this.developmentSuperAdmin.getUser();

      if (!user || payload.email !== user.email) {
        throw new UnauthorizedException('Account is unavailable');
      }

      return user;
    }

    if (!/^[1-9]\d*$/.test(payload.sub)) {
      throw new UnauthorizedException('Invalid access token');
    }

    const id = Number(payload.sub);

    if (!Number.isSafeInteger(id) || id > 2147483647) {
      throw new UnauthorizedException('Invalid access token');
    }

    const user = await this.usersService.findActiveById(id);

    if (!user) {
      throw new UnauthorizedException('Account is unavailable');
    }

    return user;
  }
}
