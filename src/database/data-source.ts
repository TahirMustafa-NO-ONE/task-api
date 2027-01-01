import 'reflect-metadata';
import 'dotenv/config';

import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';

import { getDatabaseOptions } from './database.config';

const configService = new ConfigService();

export const AppDataSource = new DataSource(
  getDatabaseOptions(configService),
);