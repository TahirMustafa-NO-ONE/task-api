import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
  QueryMethod,
  Header,
  UseGuards,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { TasksService } from './task.service';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { Role } from '../common/enums/role.enum';
import { TaskQueryDto } from '../common/dto/list-query.dto';
import { DatabaseIdPipe } from '../common/pipes/database-id.pipe';
import { TaskQueryGuard } from './guards/task-query.guard';

@Controller('tasks')
@UseGuards(RolesGuard)
@Roles(Role.ADMIN)
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Post()
  create(
    @Body() dto: CreateTaskDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.tasksService.create(dto, currentUser);
  }

  @Get()
  @Roles(Role.ADMIN, Role.USER)
  @Header('Accept-Query', 'application/json')
  @Header('Cache-Control', 'no-store')
  findAll(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Query() query: TaskQueryDto,
  ) {
    return this.tasksService.findAll(currentUser, query);
  }

  @QueryMethod()
  @Roles(Role.ADMIN, Role.USER)
  @HttpCode(HttpStatus.OK)
  @UseGuards(TaskQueryGuard)
  @Header('Accept-Query', 'application/json')
  @Header('Cache-Control', 'no-store')
  search(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() filters: TaskQueryDto,
  ) {
    return this.tasksService.findAll(currentUser, filters);
  }

  @Get(':id')
  @Roles(Role.ADMIN, Role.USER)
  @Header('Cache-Control', 'no-store')
  findOne(
    @Param('id', DatabaseIdPipe) id: number,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.tasksService.findOne(id, currentUser);
  }

  @Patch(':id')
  update(
    @Param('id', DatabaseIdPipe) id: number,
    @Body() dto: UpdateTaskDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.tasksService.update(id, dto, currentUser);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('id', DatabaseIdPipe) id: number,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.tasksService.remove(id, currentUser);
  }
}
