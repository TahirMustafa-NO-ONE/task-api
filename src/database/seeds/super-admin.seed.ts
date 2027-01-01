import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';

import { User } from '../../users/entities/user.entity';
import { Role } from '../../common/enums/role.enum';

import { seedUser } from './seed-user';

export async function seedSuperAdmin(
  usersRepository: Repository<User>,
  configService: ConfigService,
): Promise<void> {
  const name = configService.getOrThrow<string>(
    'SUPER_ADMIN_NAME',
  );

  const email = configService
    .getOrThrow<string>('SUPER_ADMIN_EMAIL')
    .trim()
    .toLowerCase();

  const password = configService.getOrThrow<string>(
    'SUPER_ADMIN_PASSWORD',
  );

  const existingSuperAdmins =
    await usersRepository.findBy({
      role: Role.SUPER_ADMIN,
    });

  if (existingSuperAdmins.length > 1) {
    throw new Error(
      'Multiple super admin accounts already exist',
    );
  }

  if (existingSuperAdmins.length === 1) {
    const existing = existingSuperAdmins[0];

    if (existing.email !== email) {
      throw new Error(
        'A super admin with a different email already exists',
      );
    }

    if (!existing.isActive) {
      throw new Error(
        'The existing super admin is inactive',
      );
    }
  }

  await seedUser(usersRepository, {
    name,
    email,
    password,
    role: Role.SUPER_ADMIN,
  });
}