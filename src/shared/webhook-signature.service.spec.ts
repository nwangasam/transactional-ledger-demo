import { Test, TestingModule } from '@nestjs/testing';
import { WebhookSignatureService } from './webhook-signature.service';
import { BadRequestException } from '@nestjs/common';

describe('WebhookSignatureService', () => {
  let service: WebhookSignatureService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [WebhookSignatureService],
    }).compile();

    service = module.get<WebhookSignatureService>(WebhookSignatureService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('verify', () => {
    const secret = 'test-secret';
    const timestamp = Math.floor(Date.now() / 1000);

    it('should throw BadRequestException when signature is missing', () => {
      const payload = Buffer.from(JSON.stringify({ test: 'data' }));

      expect(() => service.verify(payload, '', secret)).toThrow(BadRequestException);
      expect(() => service.verify(payload, '', secret)).toThrow('Missing webhook signature');
    });

    it('should throw BadRequestException when signature format is invalid', () => {
      const payload = Buffer.from(JSON.stringify({ test: 'data' }));

      expect(() => service.verify(payload, 'invalid', secret)).toThrow(BadRequestException);
      expect(() => service.verify(payload, 'invalid', secret)).toThrow('Invalid signature format');
    });

    it('should throw BadRequestException when algorithm is not sha256', () => {
      const payload = Buffer.from(JSON.stringify({ test: 'data', timestamp }));

      expect(() => service.verify(payload, 'md5=abc123', secret)).toThrow(BadRequestException);
      expect(() => service.verify(payload, 'md5=abc123', secret)).toThrow('Unsupported signature algorithm');
    });

    it('should throw BadRequestException when timestamp is missing', () => {
      const payload = Buffer.from(JSON.stringify({ test: 'data' }));

      expect(() => service.verify(payload, 'sha256=abc123', secret)).toThrow(BadRequestException);
      expect(() => service.verify(payload, 'sha256=abc123', secret)).toThrow('Missing timestamp in payload');
    });

    it('should throw BadRequestException when timestamp is outside tolerance', () => {
      const oldTimestamp = Math.floor(Date.now() / 1000) - 600; // 10 minutes ago
      const payload = Buffer.from(JSON.stringify({ test: 'data', timestamp: oldTimestamp }));

      expect(() => service.verify(payload, 'sha256=abc123', secret, 300)).toThrow(BadRequestException);
      expect(() => service.verify(payload, 'sha256=abc123', secret, 300)).toThrow('Webhook signature timestamp outside tolerance');
    });

    it('should return false for invalid signature', () => {
      const payload = Buffer.from(JSON.stringify({ test: 'data', timestamp }));

      const result = service.verify(payload, 'sha256=invalidsignature', secret);

      expect(result).toBe(false);
    });

    it('should return true for valid signature', () => {
      const testData = { test: 'data' };
      const payloadString = JSON.stringify({ ...testData, timestamp });
      const payload = Buffer.from(payloadString);
      
      const signedPayload = `${timestamp}.${payloadString}`;
      const crypto = require('crypto');
      const signature = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');

      const result = service.verify(payload, `sha256=${signature}`, secret);

      expect(result).toBe(true);
    });
  });

  describe('generateTestSignature', () => {
    const secret = 'test-secret';
    const payload = { event: 'payment.success', amount: 100 };

    it('should generate signature with correct format', () => {
      const result = service.generateTestSignature(payload, secret);

      expect(result).toHaveProperty('signature');
      expect(result).toHaveProperty('timestamp');
      expect(result).toHaveProperty('signedPayload');
      expect(result.signature).toMatch(/^sha256=[a-f0-9]+$/);
      expect(result.signedPayload).toEqual({ ...payload, timestamp: result.timestamp });
    });

    it('should generate consistent signatures for same payload and timestamp', () => {
      const fixedTimestamp = 1234567890;
      const payloadWithTimestamp = { ...payload, timestamp: fixedTimestamp };
      
      const result1 = service.generateTestSignature(payloadWithTimestamp, secret);
      const result2 = service.generateTestSignature(payloadWithTimestamp, secret);

      expect(result1.signature).toBe(result2.signature);
    });
  });
});
