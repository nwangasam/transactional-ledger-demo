import { Injectable, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IdempotencyKey } from './entities/idempotency-key.entity';
import { IdempotencyStatus } from './entities/idempotency-key.entity';

export interface IdempotencyRecord {
  key: IdempotencyKey;
  shouldProcess: boolean;
}

@Injectable()
export class IdempotencyService {
  constructor(
    @InjectRepository(IdempotencyKey)
    private readonly idempotencyKeyRepo: Repository<IdempotencyKey>,
  ) {}

  /**
   * Check if an idempotency key exists and determine if processing should proceed.
   * 
   * Returns:
   * - shouldProcess: false + existing record if already processed (SUCCESS)
   * - shouldProcess: false if currently PROCESSING (concurrent request)
   * - shouldProcess: true if key doesn't exist (safe to process)
   */
  async acquire(key: string): Promise<IdempotencyRecord> {
    const existing = await this.idempotencyKeyRepo.findOne({
      where: { key },
    });

    if (!existing) {
      // Create a new PROCESSING record
      const newKey = this.idempotencyKeyRepo.create({
        key,
        status: IdempotencyStatus.PROCESSING,
      });
      
      await this.idempotencyKeyRepo.save(newKey);
      
      return { key: newKey, shouldProcess: true };
    }

    if (existing.status === IdempotencyStatus.SUCCESS) {
      return { key: existing, shouldProcess: false };
    }

    if (existing.status === IdempotencyStatus.PROCESSING) {
      // Another request is processing this key
      throw new ConflictException('Request already in progress for this idempotency key');
    }

    // FAILED status - allow retry
    return { key: existing, shouldProcess: true };
  }

  /**
   * Mark an idempotency key as successfully processed with response snapshot
   */
  async markSuccess(key: IdempotencyKey, responseSnapshot: Record<string, any>): Promise<void> {
    key.status = IdempotencyStatus.SUCCESS;
    key.responseSnapshot = responseSnapshot;
    await this.idempotencyKeyRepo.save(key);
  }

  /**
   * Mark an idempotency key as failed
   */
  async markFailed(key: IdempotencyKey, errorMessage: string): Promise<void> {
    key.status = IdempotencyStatus.FAILED;
    key.errorMessage = errorMessage;
    await this.idempotencyKeyRepo.save(key);
  }

  /**
   * Get cached response for a successfully processed key
   */
  async getCachedResponse(key: string): Promise<Record<string, any> | null> {
    const record = await this.idempotencyKeyRepo.findOne({
      where: { key, status: IdempotencyStatus.SUCCESS },
    });
    return record?.responseSnapshot || null;
  }
}
