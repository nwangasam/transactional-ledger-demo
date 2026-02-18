import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import * as request from 'supertest';
import { AppModule } from './../src/app.module';
import { DataSource, Repository } from 'typeorm';
import { Wallet } from '../src/wallets/entities/wallet.entity';
import { LedgerEntry } from '../src/ledger/entities/ledger-entry.entity';
import { IdempotencyKey } from '../src/idempotency/entities/idempotency-key.entity';

/**
 * Integration tests for the Transactional Ledger API
 * 
 * These tests verify:
 * - Wallet creation and retrieval
 * - Fund transfers with concurrency protection
 * - Payment webhook processing with idempotency
 * - Signature verification
 * 
 * Note: These tests require a running database connection.
 * Set DATABASE_URL or use testcontainers for isolated testing.
 */
describe('Wallets API (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let walletRepo: Repository<Wallet>;
  let ledgerRepo: Repository<LedgerEntry>;
  let idempotencyRepo: Repository<IdempotencyKey>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication(new FastifyAdapter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );

    await app.init();
    await (app as NestFastifyApplication).getHttpAdapter().getInstance().ready();

    dataSource = moduleFixture.get<DataSource>(DataSource);
    walletRepo = dataSource.getRepository(Wallet);
    ledgerRepo = dataSource.getRepository(LedgerEntry);
    idempotencyRepo = dataSource.getRepository(IdempotencyKey);
  });

  beforeEach(async () => {
    // Clean up database before each test
    await ledgerRepo.delete({});
    await idempotencyRepo.delete({});
    await walletRepo.delete({});
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /wallets', () => {
    it('should create a new wallet with zero balance', async () => {
      const response = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      expect(response.body).toMatchObject({
        id: expect.any(String),
        balance: '0.00',
      });
      expect(response.body.createdAt).toBeDefined();
    });
  });

  describe('GET /wallets/:id', () => {
    it('should return wallet details with ledger entries', async () => {
      // Create a wallet first
      const createResponse = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      const walletId = createResponse.body.id;

      const response = await request((app as NestFastifyApplication).getHttpServer())
        .get(`/wallets/${walletId}`)
        .expect(200);

      expect(response.body).toMatchObject({
        id: walletId,
        balance: '0.00',
      });
      expect(response.body.ledgerEntries).toEqual([]);
    });

    it('should return 404 for non-existent wallet', async () => {
      const fakeId = '123e4567-e89b-12d3-a456-426614174999';

      await request((app as NestFastifyApplication).getHttpServer())
        .get(`/wallets/${fakeId}`)
        .expect(404);
    });
  });

  describe('POST /wallets/transfer', () => {
    it('should transfer funds between wallets', async () => {
      // Create two wallets
      const wallet1Response = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      const wallet2Response = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      // Fund wallet 1 via direct database update (simulating external credit)
      await walletRepo.update(wallet1Response.body.id, { balance: '500.00' });

      // Perform transfer
      const transferResponse = await request(
        (app as NestFastifyApplication).getHttpServer(),
      )
        .post('/wallets/transfer')
        .send({
          fromWalletId: wallet1Response.body.id,
          toWalletId: wallet2Response.body.id,
          amount: '100.00',
          reference: 'test-transfer-001',
        })
        .expect(201);

      expect(transferResponse.body.success).toBe(true);
      expect(transferResponse.body.transactionId).toBeDefined();

      // Verify balances
      const wallet1 = await walletRepo.findOne({ where: { id: wallet1Response.body.id } });
      const wallet2 = await walletRepo.findOne({ where: { id: wallet2Response.body.id } });

      expect(wallet1?.balance).toBe('400.00');
      expect(wallet2?.balance).toBe('100.00');
    });

    it('should reject transfer with insufficient balance', async () => {
      const wallet1Response = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      const wallet2Response = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets/transfer')
        .send({
          fromWalletId: wallet1Response.body.id,
          toWalletId: wallet2Response.body.id,
          amount: '100.00',
          reference: 'test-transfer-002',
        })
        .expect(400);
    });

    it('should handle idempotent transfer requests', async () => {
      const wallet1Response = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      const wallet2Response = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      // Fund wallet 1
      await walletRepo.update(wallet1Response.body.id, { balance: '500.00' });

      const idempotencyKey = 'test-idem-key-001';

      // First request
      const response1 = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets/transfer')
        .set('Idempotency-Key', idempotencyKey)
        .send({
          fromWalletId: wallet1Response.body.id,
          toWalletId: wallet2Response.body.id,
          amount: '100.00',
          reference: 'test-transfer-003',
        })
        .expect(201);

      // Second request with same idempotency key
      const response2 = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets/transfer')
        .set('Idempotency-Key', idempotencyKey)
        .send({
          fromWalletId: wallet1Response.body.id,
          toWalletId: wallet2Response.body.id,
          amount: '100.00',
          reference: 'test-transfer-003',
        })
        .expect(201);

      // Both should return same transaction ID
      expect(response1.body.transactionId).toBe(response2.body.transactionId);

      // Balance should only be debited once
      const wallet1 = await walletRepo.findOne({ where: { id: wallet1Response.body.id } });
      expect(wallet1?.balance).toBe('400.00');
    });
  });

  describe('POST /webhook/payment', () => {
    const webhookSecret = 'whsec_test_secret_key';

    it('should reject request without Idempotency-Key header', async () => {
      const walletResponse = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      const response = await request((app as NestFastifyApplication).getHttpServer())
        .post('/webhook/payment')
        .set('Webhook-Signature', 'sha256=test')
        .send({
          walletId: walletResponse.body.id,
          amount: '100.00',
          externalReference: 'pay-001',
          timestamp: Math.floor(Date.now() / 1000),
        })
        .expect(200);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Idempotency-Key');
    });

    it('should reject request without Webhook-Signature header', async () => {
      const walletResponse = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      const response = await request((app as NestFastifyApplication).getHttpServer())
        .post('/webhook/payment')
        .set('Idempotency-Key', 'test-key')
        .send({
          walletId: walletResponse.body.id,
          amount: '100.00',
          externalReference: 'pay-001',
          timestamp: Math.floor(Date.now() / 1000),
        })
        .expect(200);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Webhook-Signature');
    });

    it('should reject invalid webhook signature', async () => {
      const walletResponse = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      const response = await request((app as NestFastifyApplication).getHttpServer())
        .post('/webhook/payment')
        .set('Idempotency-Key', 'test-key')
        .set('Webhook-Signature', 'sha256=invalidsignature')
        .send({
          walletId: walletResponse.body.id,
          amount: '100.00',
          externalReference: 'pay-001',
          timestamp: Math.floor(Date.now() / 1000),
        })
        .expect(200);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Invalid webhook signature');
    });

    it('should process valid payment webhook', async () => {
      const walletResponse = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      const timestamp = Math.floor(Date.now() / 1000);
      const payload = {
        walletId: walletResponse.body.id,
        amount: '100.00',
        externalReference: 'pay-valid-001',
        timestamp,
      };

      const crypto = require('crypto');
      const signedPayload = `${timestamp}.${JSON.stringify(payload)}`;
      const signature = crypto.createHmac('sha256', webhookSecret).update(signedPayload).digest('hex');

      const response = await request((app as NestFastifyApplication).getHttpServer())
        .post('/webhook/payment')
        .set('Idempotency-Key', 'valid-payment-key')
        .set('Webhook-Signature', `sha256=${signature}`)
        .set('x-raw-body', Buffer.from(JSON.stringify(payload)))
        .send(payload)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.transactionId).toBeDefined();
    });

    it('should handle idempotent webhook requests', async () => {
      const walletResponse = await request((app as NestFastifyApplication).getHttpServer())
        .post('/wallets')
        .send({})
        .expect(201);

      const timestamp = Math.floor(Date.now() / 1000);
      const payload = {
        walletId: walletResponse.body.id,
        amount: '100.00',
        externalReference: 'pay-idem-001',
        timestamp,
      };

      const crypto = require('crypto');
      const signedPayload = `${timestamp}.${JSON.stringify(payload)}`;
      const signature = crypto.createHmac('sha256', webhookSecret).update(signedPayload).digest('hex');

      const idempotencyKey = 'idem-webhook-001';

      // First request
      const response1 = await request((app as NestFastifyApplication).getHttpServer())
        .post('/webhook/payment')
        .set('Idempotency-Key', idempotencyKey)
        .set('Webhook-Signature', `sha256=${signature}`)
        .set('x-raw-body', Buffer.from(JSON.stringify(payload)))
        .send(payload)
        .expect(200);

      // Second request with same idempotency key
      const response2 = await request((app as NestFastifyApplication).getHttpServer())
        .post('/webhook/payment')
        .set('Idempotency-Key', idempotencyKey)
        .set('Webhook-Signature', `sha256=${signature}`)
        .set('x-raw-body', Buffer.from(JSON.stringify(payload)))
        .send(payload)
        .expect(200);

      // Both should return same transaction ID
      expect(response1.body.transactionId).toBe(response2.body.transactionId);

      // Wallet should only be credited once
      const wallet = await walletRepo.findOne({ where: { id: walletResponse.body.id } });
      expect(wallet?.balance).toBe('100.00');
    });
  });
});
