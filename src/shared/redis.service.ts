import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

/**
 * RedisService
 * 
 * Provides Redis connection for:
 * - Distributed locking (optional layer for concurrency protection)
 * - Caching idempotency keys (faster than DB lookups)
 * - Rate limiting (future enhancement)
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private client: Redis | null = null;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    const host = this.configService.get<string>('redis.host', 'localhost');
    const port = this.configService.get<number>('redis.port', 6379);
    const password = this.configService.get<string>('redis.password');

    this.client = new Redis({
      host,
      port,
      password,
      retryStrategy: (times) => {
        if (times > 10) {
          return null; // Stop retrying
        }
        return Math.min(times * 100, 3000);
      },
    });

    this.client.on('error', (err) => {
      console.error('Redis connection error:', err.message);
    });

    this.client.on('connect', () => {
      console.log('Redis connected');
    });
  }

  async onModuleDestroy() {
    await this.client?.quit();
  }

  getClient(): Redis | null {
    return this.client;
  }

  /**
   * Acquire a distributed lock with automatic expiration
   * This provides an additional layer of concurrency protection
   */
  async acquireLock(key: string, ttlMs = 10000): Promise<boolean> {
    const client = this.getClient();
    if (!client) return false;

    const result = await client.set(key, '1', 'PX', ttlMs, 'NX');
    return result === 'OK';
  }

  /**
   * Release a distributed lock
   */
  async releaseLock(key: string): Promise<void> {
    const client = this.getClient();
    if (!client) return;

    await client.del(key);
  }

  /**
   * Check if a key exists (for idempotency checks)
   */
  async exists(key: string): Promise<boolean> {
    const client = this.getClient();
    if (!client) return false;

    const result = await client.exists(key);
    return result === 1;
  }
}
