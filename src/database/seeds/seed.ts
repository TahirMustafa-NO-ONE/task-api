import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';

import { AppModule } from '../../app.module';
import { User } from '../../users/entities/user.entity';

import { seedSuperAdmin } from './super-admin.seed';
import { seedDemoUsers } from './demo-users.seed';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(
    AppModule,
    {
      abortOnError: false,
    },
  );

  try {
    const configService = app.get(ConfigService);

    const dataSource = app.get(DataSource);

    const usersRepository =
      dataSource.getRepository(User);

    const isDemoSeed = process.argv.includes('--dev');

    if (isDemoSeed) {
      console.log('Starting development seeding...');

      await seedDemoUsers(
        usersRepository,
        configService,
      );
    } else {
      console.log('Starting super admin seeding...');

      await seedSuperAdmin(
        usersRepository,
        configService,
      );
    }

    console.log('Database seeding completed successfully.');
  } finally {
    await app.close();
  }
}

void bootstrap().catch((error: unknown) => {
  console.error(
    'Seeding failed:',
    error instanceof Error
      ? error.message
      : 'Unknown error',
  );

  process.exitCode = 1;
});