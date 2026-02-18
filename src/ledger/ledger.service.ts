import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LedgerEntry, LedgerEntryType } from './entities/ledger-entry.entity';

export interface CreateLedgerEntryParams {
  walletId: string;
  type: LedgerEntryType;
  amount: number;
  reference: string;
  idempotencyKey?: string;
  metadata?: Record<string, any>;
}

@Injectable()
export class LedgerService {
  constructor(
    @InjectRepository(LedgerEntry)
    private readonly ledgerEntryRepo: Repository<LedgerEntry>,
  ) {}

  /**
   * Create a ledger entry (append-only - never update or delete)
   */
  async createEntry(params: CreateLedgerEntryParams): Promise<LedgerEntry> {
    const entry = this.ledgerEntryRepo.create({
      walletId: params.walletId,
      type: params.type,
      amount: params.amount,
      reference: params.reference,
      idempotencyKey: params.idempotencyKey || null,
      metadata: params.metadata || null,
    });

    return this.ledgerEntryRepo.save(entry);
  }

  /**
   * Create multiple ledger entries atomically
   */
  async createEntries(entries: CreateLedgerEntryParams[]): Promise<LedgerEntry[]> {
    const createdEntries = entries.map((params) =>
      this.ledgerEntryRepo.create({
        walletId: params.walletId,
        type: params.type,
        amount: params.amount,
        reference: params.reference,
        idempotencyKey: params.idempotencyKey || null,
        metadata: params.metadata || null,
      }),
    );

    return this.ledgerEntryRepo.save(createdEntries);
  }

  /**
   * Get ledger entries for a wallet
   */
  async getWalletEntries(walletId: string, limit = 50): Promise<LedgerEntry[]> {
    return this.ledgerEntryRepo.find({
      where: { walletId },
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }
}
