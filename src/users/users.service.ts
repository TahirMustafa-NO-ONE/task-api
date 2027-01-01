import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  QueryFailedError,
  type FindOptionsWhere,
  ILike,
  LessThan,
} from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ManageUserDto } from './dto/manage-user.dto';
import { Role } from '../common/enums/role.enum';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { UserQueryDto, page } from '../common/dto/list-query.dto';
import { ensureDatabase } from '../database/ensure-database';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
  ) {}

  private connect() {
    return ensureDatabase(this.usersRepository.manager.connection);
  }

  private managedRole(actor: AuthenticatedUser): Role {
    if (actor.role === Role.SUPER_ADMIN) return Role.ADMIN;
    if (actor.role === Role.ADMIN) return Role.USER;
    throw new ForbiddenException(
      'User management is restricted to administrators',
    );
  }

  async findAll(actor: AuthenticatedUser, query: UserQueryDto) {
    const role = this.managedRole(actor);
    if (query.role !== undefined && query.role !== role)
      throw new ForbiddenException('You cannot manage this role');
    await this.connect();
    const base: FindOptionsWhere<User> = { role };
    if (query.before) base.id = LessThan(query.before);
    if (query.isActive !== undefined) base.isActive = query.isActive;
    const search = query.search?.trim();
    const where = search
      ? [
          { ...base, name: ILike('%' + search + '%') },
          { ...base, email: ILike('%' + search + '%') },
        ]
      : base;
    const rows = await this.usersRepository.find({
      where,
      order: { id: 'DESC' },
      take: query.limit + 1,
    });
    return page(
      rows.map((row) => this.toResponse(row)),
      query.limit,
    );
  }

  async findOne(id: number, actor: AuthenticatedUser) {
    await this.connect();
    const user = await this.usersRepository.findOneBy({
      id,
      role: this.managedRole(actor),
    });
    if (!user) throw new NotFoundException('User not found');
    return this.toResponse(user);
  }

  async create(dto: CreateUserDto) {
    return this.createWithRole(dto, Role.USER);
  }

  async createAdmin(dto: CreateUserDto, actor: AuthenticatedUser) {
    if (actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException();
    return this.createWithRole(dto, Role.ADMIN);
  }

  private async createWithRole(dto: CreateUserDto, role: Role) {
    await this.connect();
    const password = await this.hashPassword(dto.password);
    const user = this.usersRepository.create({
      name: dto.name,
      email: dto.email,
      password,
      role,
    });
    try {
      return this.toResponse(await this.usersRepository.save(user));
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  private async hashPassword(password: string) {
    if (Buffer.byteLength(password, 'utf8') > 72)
      throw new BadRequestException('Password must not exceed 72 bytes');
    return bcrypt.hash(password, 12);
  }

  async update(id: number, dto: ManageUserDto, actor: AuthenticatedUser) {
    const role = this.managedRole(actor);
    return this.updateWhere({ id, role }, dto);
  }

  async updateProfile(actor: AuthenticatedUser, dto: UpdateUserDto) {
    if (actor.id === 0)
      throw new ForbiddenException(
        'Update the development super admin profile in .env',
      );
    return this.updateWhere({ id: actor.id, isActive: true }, dto);
  }

  private async updateWhere(where: FindOptionsWhere<User>, dto: ManageUserDto) {
    await this.connect();
    const changes: Partial<User> = {};
    if (dto.name !== undefined) changes.name = dto.name;
    if (dto.email !== undefined) changes.email = dto.email;
    if (dto.password !== undefined)
      changes.password = await this.hashPassword(dto.password);
    if (dto.isActive !== undefined) changes.isActive = dto.isActive;
    if (!Object.keys(changes).length)
      throw new BadRequestException('No fields provided for update');
    try {
      const result = await this.usersRepository.update(where, changes);
      if (!result.affected) throw new NotFoundException('User not found');
      const user = await this.usersRepository.findOneBy({
        id: where.id as number,
      });
      if (!user) throw new NotFoundException('User not found');
      return this.toResponse(user);
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    const role = this.managedRole(actor);
    await this.connect();
    const result = await this.usersRepository.delete({ id, role });
    if (!result.affected) throw new NotFoundException('User not found');
  }

  async findByEmailWithPassword(email: string): Promise<User | null> {
    await this.connect();
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.email = :email', { email })
      .getOne();
  }

  async findActiveById(id: number) {
    await this.connect();
    const user = await this.usersRepository.findOneBy({ id, isActive: true });
    return user ? this.toResponse(user) : null;
  }

  private toResponse(user: User) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  private handleDatabaseError(error: unknown): never {
    if (
      error instanceof QueryFailedError &&
      (error.driverError as { code?: string }).code === '23505'
    )
      throw new ConflictException('Email is already registered');
    throw error;
  }
}
