import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Task } from './entities/task.entity';
import { TasksController } from './task.controller';
import { TasksService } from './task.service';
import { RolesGuard } from '../common/guards/roles.guard';
import { TaskQueryGuard } from './guards/task-query.guard';

@Module({
  imports: [TypeOrmModule.forFeature([Task])],
  controllers: [TasksController],
  providers: [TasksService, RolesGuard, TaskQueryGuard],
})
export class TaskModule {}
