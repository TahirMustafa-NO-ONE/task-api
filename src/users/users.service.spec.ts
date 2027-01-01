import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { UsersService } from './users.service';
import { Role } from '../common/enums/role.enum';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { UserQueryDto } from '../common/dto/list-query.dto';
const actor = { id: 1, role: Role.ADMIN } as AuthenticatedUser;
const emptyPage = {
  data: [],
  meta: { limit: 20, hasMore: false, nextCursor: null },
};

describe('UsersService database initialization', () => {
  let service: UsersService;
  const connection = { isInitialized: false, initialize: jest.fn() };
  const repository = {
    manager: { connection },
    find: jest.fn(),
    findOneBy: jest.fn(),
    createQueryBuilder: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    connection.isInitialized = false;
    repository.find.mockResolvedValue([]);
    connection.initialize.mockImplementation(async () => {
      connection.isInitialized = true;
    });
    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: repository },
      ],
    }).compile();
    service = module.get(UsersService);
  });

  it('initializes the database on the first database-backed request', async () => {
    await expect(service.findAll(actor, new UserQueryDto())).resolves.toEqual(
      emptyPage,
    );
    expect(connection.initialize).toHaveBeenCalledTimes(1);
    expect(repository.find).toHaveBeenCalledTimes(1);
  });

  it('shares initialization across simultaneous requests', async () => {
    let resolveInitialization!: () => void;
    connection.initialize.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveInitialization = resolve;
        }),
    );
    const requests = [
      service.findAll(actor, new UserQueryDto()),
      service.findAll(actor, new UserQueryDto()),
    ];
    expect(connection.initialize).toHaveBeenCalledTimes(1);
    resolveInitialization();
    await expect(Promise.all(requests)).resolves.toEqual([
      emptyPage,
      emptyPage,
    ]);
  });

  it('returns 503 while offline and retries on a later request', async () => {
    connection.initialize.mockRejectedValueOnce(
      new Error('connection refused'),
    );
    await expect(service.findAll(actor, new UserQueryDto())).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(repository.find).not.toHaveBeenCalled();
    await expect(service.findAll(actor, new UserQueryDto())).resolves.toEqual(
      emptyPage,
    );
    expect(connection.initialize).toHaveBeenCalledTimes(2);
  });

  it('uses an already initialized database without reconnecting', async () => {
    connection.isInitialized = true;
    await expect(service.findAll(actor, new UserQueryDto())).resolves.toEqual(
      emptyPage,
    );
    expect(connection.initialize).not.toHaveBeenCalled();
  });

  it('fails database login and CRUD requests cleanly when offline', async () => {
    connection.initialize.mockRejectedValue(new Error('connection refused'));
    const operations = [
      () => service.findOne(1, actor),
      () =>
        service.create({
          name: 'User',
          email: 'user@example.com',
          password: 'password',
        }),
      () => service.update(1, { name: 'Renamed' }, actor),
      () => service.remove(1, actor),
      () => service.findByEmailWithPassword('user@example.com'),
      () => service.findActiveById(1),
    ];
    for (const operation of operations) {
      await expect(operation()).rejects.toThrow(ServiceUnavailableException);
    }
    expect(repository.findOneBy).not.toHaveBeenCalled();
    expect(repository.createQueryBuilder).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
    expect(repository.delete).not.toHaveBeenCalled();
  });
});
