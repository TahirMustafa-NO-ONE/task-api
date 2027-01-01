import { ConfigService } from '@nestjs/config';
import { DataSourceOptions } from 'typeorm';
import { join } from 'path';

import { User } from '../users/entities/user.entity';

export const getDatabaseOptions = (
  configService: ConfigService,
): DataSourceOptions => ({
  type: 'postgres',

  ...(configService.get<string>('NODE_ENV') === 'development'
    ? { connectTimeoutMS: 3000 }
    : {}),

  host: configService.getOrThrow<string>('DB_HOST'),

  port: Number(configService.getOrThrow<string>('DB_PORT')),

  username: configService.getOrThrow<string>('DB_USERNAME'),

  password: configService.getOrThrow<string>('DB_PASSWORD'),

  database: configService.getOrThrow<string>('DB_DATABASE'),

  entities: [User],

  migrations: [join(__dirname, 'migrations', '*{.ts,.js}')],

  synchronize: false,

  migrationsRun: false,
});
