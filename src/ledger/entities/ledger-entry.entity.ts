import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  Index,
} from 'typeorm';
import { Wallet } from '../../wallets/entities/wallet.entity';

export enum LedgerEntryType {
  DEBIT = 'DEBIT',
  CREDIT = 'CREDIT',
}

@Entity('ledger_entries')
export class LedgerEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  @Index()
  walletId: string;

  @ManyToOne(() => Wallet, { eager: false, onDelete: 'CASCADE' })
  @Index()
  wallet: Wallet;

  @Column({
    type: 'enum',
    enum: LedgerEntryType,
  })
  type: LedgerEntryType;

  @Column('decimal', { precision: 20, scale: 2 })
  amount: number;

  @Column()
  @Index()
  reference: string;

  @Column({ nullable: true })
  @Index({ unique: true })
  idempotencyKey: string | null;

  @Column('jsonb', { nullable: true })
  metadata: Record<string, any> | null;

  @CreateDateColumn()
  createdAt: Date;
}
