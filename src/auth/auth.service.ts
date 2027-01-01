import { Injectable, UnauthorizedException } from '@nestjs/common';

import { JwtService } from '@nestjs/jwt';

import * as bcrypt from 'bcrypt';

import { UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import {
  DevelopmentSuperAdminService,
  DEVELOPMENT_SUPER_ADMIN_SUBJECT,
} from './development-super-admin.service';

@Injectable()
export class AuthService {
  private dummyHash?: Promise<string>;
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly developmentSuperAdmin: DevelopmentSuperAdminService,
  ) {}

  async login(loginDto: LoginDto) {
    const { email, password } = loginDto;

    if (Buffer.byteLength(password, 'utf8') > 72) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const superAdmin = this.developmentSuperAdmin.getUser();

    if (superAdmin && email.trim().toLowerCase() === superAdmin.email) {
      if (!(await this.developmentSuperAdmin.verifyPassword(password))) {
        throw new UnauthorizedException('Invalid email or password');
      }

      return this.issueToken(DEVELOPMENT_SUPER_ADMIN_SUBJECT, superAdmin.email);
    }

    const user = await this.usersService.findByEmailWithPassword(email);

    this.dummyHash ??= bcrypt.hash('invalid-account-dummy-password', 12);
    const isPasswordValid = await bcrypt.compare(
      password,
      user?.password ?? (await this.dummyHash),
    );

    if (!user || !user.isActive || !isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.issueToken(String(user.id));
  }

  private async issueToken(sub: string, email?: string) {
    const payload = email ? { sub, email } : { sub };

    const accessToken = await this.jwtService.signAsync(payload);

    return {
      accessToken,
      tokenType: 'Bearer',
    };
  }
}
