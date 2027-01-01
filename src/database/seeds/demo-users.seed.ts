import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';

import { User } from '../../users/entities/user.entity';
import { Role } from '../../common/enums/role.enum';

import { seedUser } from './seed-user';

export async function seedDemoUsers(
  usersRepository: Repository<User>,
  configService: ConfigService,
): Promise<void> {
  const nodeEnv =
    configService.getOrThrow<string>('NODE_ENV');

  if (nodeEnv !== 'development') {
    throw new Error(
      'Demo seeding is only allowed in development',
    );
  }

  const password = configService.getOrThrow<string>(
    'SEED_DEMO_PASSWORD',
  );

  const users = [
    {
      name: 'Demo Admin',
      email: 'admin@example.com',
      password,
      role: Role.ADMIN,
    },
    {
      name: 'Ali Ahmad',
      email: 'ali.demo@example.com',
      password,
      role: Role.USER,
    },
    {
      name: 'Ahmed Hassan',
      email: 'ahmed.demo@example.com',
      password,
      role: Role.USER,
    },
    {
      name: 'Bilal Khan',
      email: 'bilal.demo@example.com',
      password,
      role: Role.USER,
    },
    {
      name: 'Usman Tariq',
      email: 'usman.demo@example.com',
      password,
      role: Role.USER,
    },
    {
      name: 'Hamza Malik',
      email: 'hamza.demo@example.com',
      password,
      role: Role.USER,
    },
    {
      name: 'Fatima Noor',
      email: 'fatima.demo@example.com',
      password,
      role: Role.USER,
    },
    {
      name: 'Ayesha Siddiqui',
      email: 'ayesha.demo@example.com',
      password,
      role: Role.USER,
    },
    {
      name: 'Zainab Raza',
      email: 'zainab.demo@example.com',
      password,
      role: Role.USER,
    },
    {
      name: 'Umar Farooq',
      email: 'umar.demo@example.com',
      password,
      role: Role.USER,
    },
    {
      name: 'Maryam Iqbal',
      email: 'maryam.demo@example.com',
      password,
      role: Role.USER,
    },
    {
      name: 'Saad Qureshi',
      email: 'saad.demo@example.com',
      password,
      role: Role.USER,
    },
    {
      name: 'Hira Sheikh',
      email: 'hira.demo@example.com',
      password,
      role: Role.USER,
    },
  ];

  for (const user of users) {
    await seedUser(usersRepository, user);
  }
}