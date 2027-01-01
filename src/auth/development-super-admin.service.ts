import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { Role } from '../common/enums/role.enum';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';

// Separate from numeric database IDs so this token cannot impersonate a row.
export const DEVELOPMENT_SUPER_ADMIN_SUBJECT = 'development-super-admin';

@Injectable()
export class DevelopmentSuperAdminService {
  private readonly startedAt = new Date();
  private passwordHash?: Promise<string>;

  constructor(private readonly configService: ConfigService) {}

  getUser(): AuthenticatedUser | null {
    if (this.configService.get<string>('NODE_ENV') !== 'development') {
      return null;
    }

    const email = this.configService
      .get<string>('SUPER_ADMIN_EMAIL')
      ?.trim()
      .toLowerCase();
    const password = this.configService.get<string>('SUPER_ADMIN_PASSWORD');

    if (!email || !password || Buffer.byteLength(password, 'utf8') > 72) {
      return null;
    }

    return {
      // This account is not persisted; 0 is outside the database ID range.
      id: 0,
      name: this.configService.get<string>('SUPER_ADMIN_NAME') || 'Super Admin',
      email,
      role: Role.SUPER_ADMIN,
      isActive: true,
      createdAt: this.startedAt,
      updatedAt: this.startedAt,
    };
  }

  async verifyPassword(password: string): Promise<boolean> {
    if (!this.getUser() || Buffer.byteLength(password, 'utf8') > 72) {
      return false;
    }

    this.passwordHash ??= bcrypt.hash(
      this.configService.getOrThrow<string>('SUPER_ADMIN_PASSWORD'),
      12,
    );

    return bcrypt.compare(password, await this.passwordHash);
  }
}
