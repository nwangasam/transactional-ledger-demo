import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { WalletsService } from './wallets.service';
import { Wallet } from './entities/wallet.entity';
import { LedgerService } from '../ledger/ledger.service';
import { IdempotencyService } from '../idempotency/idempotency.service';
import { LedgerEntryType } from '../ledger/entities/ledger-entry.entity';
import { BadRequestException, NotFoundException } from '@nestjs/common';

describe('WalletsService', () => {
  let service: WalletsService;
  let walletRepo: Repository<Wallet>;
  let ledgerService: LedgerService;
  let idempotencyService: IdempotencyService;
  let dataSource: DataSource;

  const mockWallet = {
    id: '123e4567-e89b-12d3-a456-426614174000',
    balance: '0.00',
    version: 0,
    createdAt: new Date(),
  };

  const mockWalletRepo = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
  };

  const mockLedgerService = {
    createEntry: jest.fn(),
    createEntries: jest.fn(),
    getWalletEntries: jest.fn(),
  };

  const mockIdempotencyService = {
    acquire: jest.fn(),
    markSuccess: jest.fn(),
    markFailed: jest.fn(),
    getCachedResponse: jest.fn(),
  };

  const mockTransactionManager = {
    findOne: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
  };

  const mockDataSource = {
    transaction: jest.fn((callback) => callback(mockTransactionManager)),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true })],
      providers: [
        WalletsService,
        {
          provide: getRepositoryToken(Wallet),
          useValue: mockWalletRepo,
        },
        {
          provide: LedgerService,
          useValue: mockLedgerService,
        },
        {
          provide: IdempotencyService,
          useValue: mockIdempotencyService,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    service = module.get<WalletsService>(WalletsService);
    walletRepo = module.get<Repository<Wallet>>(getRepositoryToken(Wallet));
    ledgerService = module.get<LedgerService>(LedgerService);
    idempotencyService = module.get<IdempotencyService>(IdempotencyService);
    dataSource = module.get<DataSource>(DataSource);

    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create a new wallet with zero balance', async () => {
      mockWalletRepo.create.mockReturnValue(mockWallet);
      mockWalletRepo.save.mockResolvedValue(mockWallet);

      const result = await service.create();

      expect(walletRepo.create).toHaveBeenCalledWith({ balance: 0 });
      expect(walletRepo.save).toHaveBeenCalledWith(mockWallet);
      expect(result).toEqual(mockWallet);
    });
  });

  describe('findById', () => {
    it('should return wallet with ledger entries', async () => {
      const ledgerEntries = [
        {
          id: 'entry-1',
          type: LedgerEntryType.CREDIT,
          amount: '100.00',
          reference: 'ref-1',
          createdAt: new Date(),
        },
      ];

      mockWalletRepo.findOne.mockResolvedValue(mockWallet);
      mockLedgerService.getWalletEntries.mockResolvedValue(ledgerEntries);

      const result = await service.findById(mockWallet.id);

      expect(walletRepo.findOne).toHaveBeenCalledWith({
        where: { id: mockWallet.id },
      });
      expect(ledgerService.getWalletEntries).toHaveBeenCalledWith(mockWallet.id, 10);
      expect(result.ledgerEntries).toEqual(ledgerEntries);
    });

    it('should throw NotFoundException when wallet not found', async () => {
      mockWalletRepo.findOne.mockResolvedValue(null);

      await expect(service.findById('non-existent-id')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('transfer', () => {
    const transferParams = {
      fromWalletId: 'wallet-1',
      toWalletId: 'wallet-2',
      amount: 100,
      reference: 'transfer-001',
    };

    const fromWallet = { id: 'wallet-1', balance: '500.00' };
    const toWallet = { id: 'wallet-2', balance: '200.00' };

    it('should throw BadRequestException when transferring to same wallet', async () => {
      await expect(
        service.transfer({
          fromWalletId: 'wallet-1',
          toWalletId: 'wallet-1',
          amount: 100,
          reference: 'transfer-001',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException when wallet not found', async () => {
      mockTransactionManager.findOne.mockResolvedValue(null);

      await expect(service.transfer(transferParams)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw BadRequestException when insufficient balance', async () => {
      mockTransactionManager.findOne
        .mockResolvedValueOnce({ ...fromWallet, balance: '50.00' })
        .mockResolvedValueOnce(toWallet);

      await expect(service.transfer(transferParams)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should successfully transfer funds between wallets', async () => {
      mockTransactionManager.findOne
        .mockResolvedValueOnce(fromWallet)
        .mockResolvedValueOnce(toWallet);
      mockTransactionManager.save.mockResolvedValue({});
      mockTransactionManager.update.mockResolvedValue({});

      const result = await service.transfer(transferParams);

      expect(dataSource.transaction).toHaveBeenCalled();
      expect(mockTransactionManager.findOne).toHaveBeenCalledWith(Wallet, {
        where: { id: transferParams.fromWalletId },
        lock: { mode: 'pessimistic_write' },
      });
      expect(mockTransactionManager.save).toHaveBeenCalledTimes(2); // debit + credit entries
      expect(mockTransactionManager.update).toHaveBeenCalledTimes(2); // both wallets
      expect(result).toHaveProperty('transactionId');
    });

    it('should handle idempotency key and return cached result if already processed', async () => {
      const idempotencyKey = 'idem-key-123';
      mockIdempotencyService.acquire.mockResolvedValue({
        key: { id: 'existing-id' },
        shouldProcess: false,
      });

      const result = await service.transfer({
        ...transferParams,
        idempotencyKey,
      });

      expect(idempotencyService.acquire).toHaveBeenCalledWith(idempotencyKey);
      expect(result).toEqual({ transactionId: 'existing-id' });
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('should mark idempotency as failed on transaction error', async () => {
      mockIdempotencyService.acquire.mockResolvedValue({
        key: { id: 'key-1' },
        shouldProcess: true,
      });
      mockTransactionManager.findOne.mockRejectedValue(new Error('DB error'));

      await expect(service.transfer(transferParams)).rejects.toThrow();
      expect(idempotencyService.markFailed).toHaveBeenCalled();
    });
  });

  describe('processPaymentWebhook', () => {
    const webhookParams = {
      walletId: 'wallet-1',
      amount: 100,
      externalReference: 'payment-001',
      idempotencyKey: 'idem-webhook-123',
    };

    const wallet = { id: 'wallet-1', balance: '500.00' };

    it('should throw NotFoundException when wallet not found', async () => {
      mockIdempotencyService.acquire.mockResolvedValue({
        key: { id: 'key-1' },
        shouldProcess: true,
      });
      mockTransactionManager.findOne.mockResolvedValue(null);

      await expect(service.processPaymentWebhook(webhookParams)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should return cached result if idempotency key already processed', async () => {
      mockIdempotencyService.acquire.mockResolvedValue({
        key: { id: 'existing-key' },
        shouldProcess: false,
      });

      const result = await service.processPaymentWebhook(webhookParams);

      expect(result).toEqual({ transactionId: 'existing-key' });
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('should successfully process payment and credit wallet', async () => {
      mockIdempotencyService.acquire.mockResolvedValue({
        key: { id: 'key-1' },
        shouldProcess: true,
      });
      mockTransactionManager.findOne.mockResolvedValue(wallet);
      mockTransactionManager.save.mockResolvedValue({});
      mockTransactionManager.update.mockResolvedValue({});

      const result = await service.processPaymentWebhook(webhookParams);

      expect(mockTransactionManager.save).toHaveBeenCalledWith(
        'ledger_entries',
        expect.objectContaining({
          walletId: wallet.id,
          type: LedgerEntryType.CREDIT,
          amount: webhookParams.amount,
          idempotencyKey: webhookParams.idempotencyKey,
        }),
      );
      expect(mockIdempotencyService.markSuccess).toHaveBeenCalled();
      expect(result).toHaveProperty('transactionId');
    });

    it('should mark idempotency as failed on error', async () => {
      mockIdempotencyService.acquire.mockResolvedValue({
        key: { id: 'key-1' },
        shouldProcess: true,
      });
      mockTransactionManager.findOne.mockRejectedValue(new Error('DB error'));

      await expect(service.processPaymentWebhook(webhookParams)).rejects.toThrow();
      expect(idempotencyService.markFailed).toHaveBeenCalled();
    });
  });
});
