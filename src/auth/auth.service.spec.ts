import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { User } from '../schemas/user.schema';
import { Project } from '../schemas/project.schema';

describe('AuthService', () => {
  let service: AuthService;
  let mockUserModel: any;
  let mockProjectModel: any;

  beforeEach(async () => {
    mockUserModel = {
      findOne: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
    };
    mockProjectModel = {
      updateMany: jest.fn().mockResolvedValue({ modifiedCount: 0 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: getModelToken(User.name),
          useValue: mockUserModel,
        },
        {
          provide: getModelToken(Project.name),
          useValue: mockProjectModel,
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => (key === 'JWT_SECRET' ? 'test-secret-key' : undefined)),
          },
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('signs and verifies a local JWT token and rejects tampered tokens', () => {
    const token = service.signLocalToken('user123');
    const payload = service.verifyLocalToken(token);
    expect(payload).not.toBeNull();
    expect(payload?.sub).toBe('user123');
    expect(payload?.type).toBe('local');

    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
    expect(service.verifyLocalToken(tampered)).toBeNull();
  });

  it('registers a user with username and password and returns a verifiable token', async () => {
    mockUserModel.findOne.mockResolvedValue(null);
    mockUserModel.create.mockImplementation(async (data: any) => ({
      _id: { toString: () => '507f1f77bcf86cd799439011' },
      ...data,
    }));

    const result = await service.register({
      username: 'Luciana_Dev',
      password: 'Password123',
      name: 'Luciana',
    });

    expect(mockUserModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        username: 'luciana_dev',
        name: 'Luciana',
        passwordHash: expect.stringContaining(':'),
      }),
    );
    expect(result.user).toEqual({
      _id: '507f1f77bcf86cd799439011',
      username: 'luciana_dev',
      email: undefined,
      name: 'Luciana',
      avatar: '',
    });
    expect(service.verifyLocalToken(result.token)?.sub).toBe('507f1f77bcf86cd799439011');
  });

  it('rejects invalid username, short password, and duplicate username on register', async () => {
    await expect(service.register({ username: 'a b', password: 'Password123' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.register({ username: 'valid_user', password: '123' })).rejects.toThrow(
      BadRequestException,
    );

    mockUserModel.findOne.mockResolvedValueOnce({ _id: 'existing' });
    await expect(
      service.register({ username: 'valid_user', password: 'Password123' }),
    ).rejects.toThrow(ConflictException);
  });

  it('logs in with username + password and rejects wrong password or Google-only user', async () => {
    let savedHash = '';
    mockUserModel.findOne.mockResolvedValueOnce(null);
    mockUserModel.create.mockImplementationOnce(async (data: any) => {
      savedHash = data.passwordHash;
      return { _id: { toString: () => 'u1' }, ...data };
    });

    await service.register({ username: 'carlos', password: 'MySecret99' });

    mockUserModel.findOne.mockReturnValueOnce({
      select: jest.fn().mockResolvedValue({
        _id: { toString: () => 'u1' },
        username: 'carlos',
        name: 'carlos',
        passwordHash: savedHash,
      }),
    });
    const loginRes = await service.login({ identifier: 'CARLOS', password: 'MySecret99' });
    expect(loginRes.user.username).toBe('carlos');
    expect(service.verifyLocalToken(loginRes.token)?.sub).toBe('u1');

    mockUserModel.findOne.mockReturnValueOnce({
      select: jest.fn().mockResolvedValue({
        _id: { toString: () => 'u1' },
        username: 'carlos',
        passwordHash: savedHash,
      }),
    });
    await expect(service.login({ identifier: 'carlos', password: 'WrongPassword' })).rejects.toThrow(
      UnauthorizedException,
    );

    mockUserModel.findOne.mockReturnValueOnce({
      select: jest.fn().mockResolvedValue({
        _id: { toString: () => 'u2' },
        email: 'google@example.com',
      }),
    });
    await expect(
      service.login({ identifier: 'google@example.com', password: 'anything' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('claims pending project invitations when registering with email', async () => {
    mockUserModel.findOne.mockResolvedValue(null);
    mockUserModel.create.mockImplementation(async (data: any) => ({
      _id: { toString: () => 'u99' },
      ...data,
    }));

    await service.register({
      username: 'invitado1',
      password: 'Password123',
      email: 'Invitado1@Gmail.com',
    });

    expect(mockProjectModel.updateMany).toHaveBeenCalledWith(
      { pendingInvites: 'invitado1@gmail.com' },
      {
        $addToSet: { members: 'u99' },
        $pull: { pendingInvites: 'invitado1@gmail.com' },
      },
    );
  });
});
