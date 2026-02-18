import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IdempotencyService } from './idempotency.service';
import { IdempotencyKey, IdempotencyStatus } from './entities/idempotency-key.entity';
import { ConflictException } from '@nestjs/common';

describe('IdempotencyService', () => {
  let service: IdempotencyService;
  let repo: Repository<IdempotencyKey>;

  const mockRepo = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IdempotencyService,
        {
          provide: getRepositoryToken(IdempotencyKey),
          useValue: mockRepo,
        },
      ],
    }).compile();

    service = module.get<IdempotencyService>(IdempotencyService);
    repo = module.get<Repository<IdempotencyKey>>(getRepositoryToken(IdempotencyKey));

    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('acquire', () => {
    const testKey = 'test-idempotency-key';

    it('should create new PROCESSING record when key does not exist', async () => {
      mockRepo.findOne.mockResolvedValue(null);
      mockRepo.create.mockReturnValue({ id: 'new-id', key: testKey, status: IdempotencyStatus.PROCESSING });
      mockRepo.save.mockResolvedValue({ id: 'new-id', key: testKey, status: IdempotencyStatus.PROCESSING });

      const result = await service.acquire(testKey);

      expect(repo.findOne).toHaveBeenCalledWith({ where: { key: testKey } });
      expect(repo.create).toHaveBeenCalledWith({
        key: testKey,
        status: IdempotencyStatus.PROCESSING,
      });
      expect(result.shouldProcess).toBe(true);
      expect(result.key.status).toBe(IdempotencyStatus.PROCESSING);
    });

    it('should return existing SUCCESS record with shouldProcess=false', async () => {
      const existingKey = {
        id: 'existing-id',
        key: testKey,
        status: IdempotencyStatus.SUCCESS,
        responseSnapshot: { result: 'success' },
      };

      mockRepo.findOne.mockResolvedValue(existingKey);

      const result = await service.acquire(testKey);

      expect(result.shouldProcess).toBe(false);
      expect(result.key).toEqual(existingKey);
    });

    it('should throw ConflictException when key is PROCESSING', async () => {
      const processingKey = {
        id: 'processing-id',
        key: testKey,
        status: IdempotencyStatus.PROCESSING,
      };

      mockRepo.findOne.mockResolvedValue(processingKey);

      await expect(service.acquire(testKey)).rejects.toThrow(ConflictException);
    });

    it('should allow retry when key is FAILED', async () => {
      const failedKey = {
        id: 'failed-id',
        key: testKey,
        status: IdempotencyStatus.FAILED,
        errorMessage: 'Previous error',
      };

      mockRepo.findOne.mockResolvedValue(failedKey);

      const result = await service.acquire(testKey);

      expect(result.shouldProcess).toBe(true);
    });
  });

  describe('markSuccess', () => {
    it('should mark key as SUCCESS with response snapshot', async () => {
      const key = {
        id: 'key-id',
        key: 'test-key',
        status: IdempotencyStatus.PROCESSING,
      } as IdempotencyKey;

      const responseSnapshot = { transactionId: 'tx-123', balance: '100.00' };

      await service.markSuccess(key, responseSnapshot);

      expect(key.status).toBe(IdempotencyStatus.SUCCESS);
      expect(key.responseSnapshot).toEqual(responseSnapshot);
      expect(repo.save).toHaveBeenCalledWith(key);
    });
  });

  describe('markFailed', () => {
    it('should mark key as FAILED with error message', async () => {
      const key = {
        id: 'key-id',
        key: 'test-key',
        status: IdempotencyStatus.PROCESSING,
      } as IdempotencyKey;

      await service.markFailed(key, 'Database connection error');

      expect(key.status).toBe(IdempotencyStatus.FAILED);
      expect(key.errorMessage).toBe('Database connection error');
      expect(repo.save).toHaveBeenCalledWith(key);
    });
  });

  describe('getCachedResponse', () => {
    it('should return response snapshot for SUCCESS key', async () => {
      const successKey = {
        id: 'key-id',
        key: 'test-key',
        status: IdempotencyStatus.SUCCESS,
        responseSnapshot: { result: 'cached' },
      };

      mockRepo.findOne.mockResolvedValue(successKey);

      const result = await service.getCachedResponse('test-key');

      expect(result).toEqual({ result: 'cached' });
    });

    it('should return null for non-existent key', async () => {
      mockRepo.findOne.mockResolvedValue(null);

      const result = await service.getCachedResponse('non-existent-key');

      expect(result).toBeNull();
    });
  });
});
