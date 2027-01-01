import {
  Injectable,
  ConflictException,
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { InjectRepository } from '@nestjs/typeorm';

import { Repository, QueryFailedError } from 'typeorm';

import * as bcrypt from 'bcrypt';

import { User } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { Role } from '../common/enums/role.enum';

@Injectable()
export class UsersService {
  private databaseInitialization?: Promise<void>;

  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  async findAll() {
    await this.ensureDatabaseConnection();
    const users = await this.usersRepository.find();

    return users.map((user) => this.toResponse(user));
  }

  async findOne(id: number) {
    this.validateId(id);
    await this.ensureDatabaseConnection();

    const user = await this.usersRepository.findOneBy({
      id,
    });

    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    return this.toResponse(user);
  }

  private validateId(id: number): void {
    if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
      throw new BadRequestException('Invalid user ID');
    }
  }

  async create(createUserDto: CreateUserDto) {
    await this.ensureDatabaseConnection();
    const { name, email, password } = createUserDto;

    const existingUser = await this.usersRepository.findOneBy({ email });

    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }

    const hashedPassword = await this.hashPassword(password);

    const user = this.usersRepository.create({
      name,
      email,
      password: hashedPassword,
      role: Role.USER,
    });

    try {
      const savedUser = await this.usersRepository.save(user);

      return this.toResponse(savedUser);
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  private async hashPassword(password: string): Promise<string> {
    if (Buffer.byteLength(password, 'utf8') > 72) {
      throw new BadRequestException('Password must not exceed 72 bytes');
    }

    return bcrypt.hash(password, 12);
  }

  async update(id: number, updateUserDto: UpdateUserDto) {
    this.validateId(id);
    await this.ensureDatabaseConnection();

    const changes: Partial<User> = {};

    if (updateUserDto.name !== undefined) {
      changes.name = updateUserDto.name;
    }

    if (updateUserDto.email !== undefined) {
      changes.email = updateUserDto.email;
    }

    if (updateUserDto.password !== undefined) {
      changes.password = await this.hashPassword(updateUserDto.password);
    }

    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('No fields provided for update');
    }

    try {
      const result = await this.usersRepository.update(id, changes);

      if (result.affected === 0) {
        throw new NotFoundException(`User with ID ${id} not found`);
      }

      return this.findOne(id);
    } catch (error) {
      this.handleDatabaseError(error);
    }
  }

  async remove(id: number): Promise<void> {
    this.validateId(id);
    await this.ensureDatabaseConnection();

    const result = await this.usersRepository.delete(id);

    if (result.affected === 0) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
  }

  async findByEmailWithPassword(email: string): Promise<User | null> {
    await this.ensureDatabaseConnection();
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.email = :email', { email })
      .getOne();
  }

  async findActiveById(id: number) {
    await this.ensureDatabaseConnection();
    const user = await this.usersRepository.findOneBy({
      id,
      isActive: true,
    });

    if (!user) {
      return null;
    }

    return this.toResponse(user);
  }

  private async ensureDatabaseConnection(): Promise<void> {
    const dataSource = this.usersRepository.manager.connection;

    if (dataSource.isInitialized) {
      return;
    }

    // Share the first connection attempt across concurrent requests.
    // A later request retries if Postgres was unavailable at startup.
    this.databaseInitialization ??= dataSource
      .initialize()
      .then(() => undefined)
      .catch(() => {
        throw new ServiceUnavailableException('Database is unavailable');
      })
      .finally(() => {
        this.databaseInitialization = undefined;
      });

    await this.databaseInitialization;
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
    if (error instanceof QueryFailedError) {
      const driverError = error.driverError as {
        code?: string;
      };

      if (driverError.code === '23505') {
        throw new ConflictException('Email is already registered');
      }
    }

    throw error;
  }
}
