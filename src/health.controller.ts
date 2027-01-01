import { Controller, Get } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Public } from './common/decorators/public.decorator';
import { ensureDatabase } from './database/ensure-database';

@Public()
@Controller()
export class HealthController {
  constructor(private readonly dataSource: DataSource) {}
  @Get('health')
  health() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    await ensureDatabase(this.dataSource);
    await this.dataSource.query('SELECT 1');
    return { status: 'ok', database: 'up' };
  }
}
