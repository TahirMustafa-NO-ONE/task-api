import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from './users/users.module';
import { getDatabaseOptions } from './database/database.config';
import { AuthModule } from './auth/auth.module';
import { TaskModule } from './task/task.module';
import { HealthController } from './health.controller';
import { ApiDocsController } from './api-docs.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        ...getDatabaseOptions(configService),
        // Development login must be available before Postgres is reachable.
        manualInitialization:
          configService.get<string>('NODE_ENV') === 'development',
      }),
    }),
    UsersModule,
    AuthModule,
    TaskModule,
  ],
  controllers: [AppController, HealthController, ApiDocsController],
  providers: [AppService],
})
export class AppModule {}
