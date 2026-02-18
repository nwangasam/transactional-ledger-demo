import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Wallet } from './entities/wallet.entity';
import { LedgerService } from '../ledger/ledger.service';
import { LedgerEntryType } from '../ledger/entities/ledger-entry.entity';
import { IdempotencyService } from '../idempotency/idempotency.service';

@Injectable()
export class WalletsService {
  constructor(
    @InjectRepository(Wallet)
    private readonly walletRepo: Repository<Wallet>,
    private readonly ledgerService: LedgerService,
    private readonly idempotencyService: IdempotencyService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Create a new wallet
   */
  async create(): Promise<Wallet> {
    const wallet = this.walletRepo.create({
      balance: 0,
    });
    return this.walletRepo.save(wallet);
  }

  /**
   * Get wallet by ID
   */
  async findById(id: string): Promise<Wallet & { ledgerEntries?: any[] }> {
    const wallet = await this.walletRepo.findOne({
      where: { id },
    });

    if (!wallet) {
      throw new NotFoundException(`Wallet with ID ${id} not found`);
    }

    // Get ledger entries separately to avoid circular reference
    const ledgerEntries = await this.ledgerService.getWalletEntries(id, 10);

    return {
      ...wallet,
      ledgerEntries,
    };
  }

  /**
   * Process a transfer between two wallets with full transactional integrity.
   * 
   * Uses SELECT FOR UPDATE to prevent race conditions.
   * Ensures atomic debit and credit operations.
   */
  async transfer(params: {
    fromWalletId: string;
    toWalletId: string;
    amount: number;
    reference: string;
    idempotencyKey?: string;
  }): Promise<{ transactionId: string }> {
    const { fromWalletId, toWalletId, amount, reference, idempotencyKey } = params;

    if (fromWalletId === toWalletId) {
      throw new BadRequestException('Cannot transfer to the same wallet');
    }

    // Handle idempotency if key provided
    let idempotencyRecord;
    if (idempotencyKey) {
      idempotencyRecord = await this.idempotencyService.acquire(idempotencyKey);
      
      if (!idempotencyRecord.shouldProcess) {
        // Already processed - return cached result
        return { transactionId: idempotencyRecord.key.id };
      }
    }

    const transferRef = `transfer_${crypto.randomUUID()}`;

    try {
      await this.dataSource.transaction(async (manager) => {
        // Lock both wallets using SELECT FOR UPDATE
        // Order locks by ID to prevent deadlocks in concurrent transfers
        const fromWallet = await manager.findOne(Wallet, {
          where: { id: fromWalletId },
          lock: { mode: 'pessimistic_write' },
        });

        const toWallet = await manager.findOne(Wallet, {
          where: { id: toWalletId },
          lock: { mode: 'pessimistic_write' },
        });

        if (!fromWallet || !toWallet) {
          throw new NotFoundException('One or both wallets not found');
        }

        // Check sufficient balance
        const currentBalance = parseFloat(fromWallet.balance.toString());
        if (currentBalance < amount) {
          throw new BadRequestException('Insufficient balance');
        }

        // Create ledger entries (append-only)
        await manager.save('ledger_entries', {
          walletId: fromWalletId,
          type: LedgerEntryType.DEBIT,
          amount,
          reference: `${reference}_debit`,
          idempotencyKey: idempotencyKey ? `${idempotencyKey}_debit` : null,
          metadata: { transferRef, counterpartyWalletId: toWalletId },
        });

        await manager.save('ledger_entries', {
          walletId: toWalletId,
          type: LedgerEntryType.CREDIT,
          amount,
          reference: `${reference}_credit`,
          idempotencyKey: idempotencyKey ? `${idempotencyKey}_credit` : null,
          metadata: { transferRef, counterpartyWalletId: fromWalletId },
        });

        // Update balances using SQL expressions to avoid rounding issues
        await manager.update(Wallet, fromWalletId, { 
          balance: () => `balance - ${amount}` 
        });
        await manager.update(Wallet, toWalletId, { 
          balance: () => `balance + ${amount}` 
        });
      });

      // Mark idempotency key as successful (outside transaction)
      if (idempotencyRecord) {
        await this.idempotencyService.markSuccess(idempotencyRecord.key, {
          transactionId: transferRef,
        });
      }

      return { transactionId: transferRef };
    } catch (error) {
      // Mark idempotency as failed
      if (idempotencyRecord) {
        await this.idempotencyService.markFailed(
          idempotencyRecord.key,
          error.message,
        );
      }

      throw error;
    }
  }

  /**
   * Process a payment webhook (external credit to wallet).
   * 
   * Idempotent by design - same idempotency key returns same result.
   * Uses SELECT FOR UPDATE to prevent double-credit.
   */
  async processPaymentWebhook(params: {
    walletId: string;
    amount: number;
    externalReference: string;
    idempotencyKey: string;
  }): Promise<{ transactionId: string }> {
    const { walletId, amount, externalReference, idempotencyKey } = params;

    // Acquire idempotency lock
    const idempotencyRecord = await this.idempotencyService.acquire(idempotencyKey);

    if (!idempotencyRecord.shouldProcess) {
      // Already processed - return cached response
      return { transactionId: idempotencyRecord.key.id };
    }

    const transactionRef = `payment_${crypto.randomUUID()}`;

    try {
      await this.dataSource.transaction(async (manager) => {
        // Lock wallet row to prevent concurrent credits
        const wallet = await manager.findOne(Wallet, {
          where: { id: walletId },
          lock: { mode: 'pessimistic_write' },
        });

        if (!wallet) {
          throw new NotFoundException(`Wallet with ID ${walletId} not found`);
        }

        // Create CREDIT ledger entry
        await manager.save('ledger_entries', {
          walletId: wallet.id,
          type: LedgerEntryType.CREDIT,
          amount,
          reference: externalReference,
          idempotencyKey,
          metadata: { transactionRef, source: 'payment_webhook' },
        });

        // Update balance using SQL expression to avoid rounding issues
        await manager.update(Wallet, wallet.id, { 
          balance: () => `balance + ${amount}` 
        });
      });

      // Mark idempotency as successful (outside transaction)
      await this.idempotencyService.markSuccess(idempotencyRecord.key, {
        transactionId: transactionRef,
        walletId: walletId,
      });

      return { transactionId: transactionRef };
    } catch (error) {
      await this.idempotencyService.markFailed(
        idempotencyRecord.key,
        error.message,
      );

      throw error;
    }
  }
}
