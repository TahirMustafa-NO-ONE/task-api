import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Role } from '../common/enums/role.enum';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { Task } from './entities/task.entity';
import { User } from '../users/entities/user.entity';
import { TaskQueryDto, page } from '../common/dto/list-query.dto';
import { ensureDatabase } from '../database/ensure-database';

@Injectable()
export class TasksService {
  constructor(
    @InjectRepository(Task) private readonly tasksRepository: Repository<Task>,
    private readonly dataSource: DataSource,
  ) {}

  private async authorize(actor: AuthenticatedUser, readOnly = false) {
    if (actor.role !== Role.ADMIN && !(readOnly && actor.role === Role.USER))
      throw new ForbiddenException(
        readOnly
          ? 'Task access is restricted to admins and assigned users'
          : 'Only admins manage tasks',
      );
    await ensureDatabase(this.dataSource);
  }

  private async validateOwner(userId: number | undefined): Promise<number> {
    if (!userId)
      throw new BadRequestException(
        'userId is required: assign the task to a regular user',
      );
    const user = await this.dataSource
      .getRepository(User)
      .findOneBy({ id: userId, role: Role.USER, isActive: true });
    if (!user)
      throw new BadRequestException(
        'Task owner must be an active regular user',
      );
    return userId;
  }

  async create(dto: CreateTaskDto, actor: AuthenticatedUser) {
    await this.authorize(actor);
    const userId = await this.validateOwner(dto.userId);
    const task = this.tasksRepository.create({
      title: dto.title,
      description: dto.description ?? null,
      userId,
    });
    return this.toResponse(await this.tasksRepository.save(task));
  }

  async findAll(actor: AuthenticatedUser, query: TaskQueryDto) {
    await this.authorize(actor, true);
    if (
      actor.role === Role.USER &&
      query.userId !== undefined &&
      query.userId !== actor.id
    ) {
      throw new ForbiddenException('You can only view tasks assigned to you');
    }
    const userId = actor.role === Role.USER ? actor.id : query.userId;
    const qb = this.tasksRepository.createQueryBuilder('task');
    if (query.before)
      qb.andWhere('task.id < :before', { before: query.before });
    if (userId !== undefined) qb.andWhere('task.user_id = :userId', { userId });
    if (query.completed !== undefined)
      qb.andWhere('task.completed = :completed', {
        completed: query.completed,
      });
    if (query.search?.trim())
      qb.andWhere(
        '(task.title ILIKE :search OR task.description ILIKE :search)',
        { search: '%' + query.search.trim() + '%' },
      );
    const tasks = await qb
      .orderBy('task.id', 'DESC')
      .take(query.limit + 1)
      .getMany();
    return page(
      tasks.map((task) => this.toResponse(task)),
      query.limit,
    );
  }

  async findOne(id: number, actor: AuthenticatedUser) {
    await this.authorize(actor, true);
    const task = await this.tasksRepository.findOneBy(
      actor.role === Role.USER ? { id, userId: actor.id } : { id },
    );
    if (!task) throw new NotFoundException('Task not found');
    return this.toResponse(task);
  }

  async update(id: number, dto: UpdateTaskDto, actor: AuthenticatedUser) {
    await this.authorize(actor);
    const changes: Partial<Task> = {};
    if (dto.title !== undefined) changes.title = dto.title;
    if (dto.description !== undefined) changes.description = dto.description;
    if (dto.completed !== undefined) changes.completed = dto.completed;
    if (dto.userId !== undefined)
      changes.userId = await this.validateOwner(dto.userId);
    if (!Object.keys(changes).length)
      throw new BadRequestException('No fields provided for update');
    const result = await this.tasksRepository.update({ id }, changes);
    if (!result.affected) throw new NotFoundException('Task not found');
    return this.findOne(id, actor);
  }

  async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    await this.authorize(actor);
    const result = await this.tasksRepository.delete({ id });
    if (!result.affected) throw new NotFoundException('Task not found');
  }

  private toResponse(task: Task) {
    return {
      id: task.id,
      title: task.title,
      description: task.description,
      completed: task.completed,
      userId: task.userId,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    };
  }
}
