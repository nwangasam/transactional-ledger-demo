import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  VersionColumn,
} from 'typeorm';

@Entity('wallets')
export class Wallet {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('decimal', { precision: 20, scale: 2, default: 0 })
  balance: number;

  @Column('int', { default: 0 })
  version: number;

  @CreateDateColumn()
  createdAt: Date;
}
