import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Wallet } from './entities/wallet.entity';
import { WalletsController } from './wallets.controller';
import { WebhookController } from './webhook.controller';
import { WalletsService } from './wallets.service';
import { LedgerModule } from '../ledger/ledger.module';
import { IdempotencyModule } from '../idempotency/idempotency.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Wallet]),
    LedgerModule,
    IdempotencyModule,
  ],
  controllers: [WalletsController, WebhookController],
  providers: [WalletsService],
  exports: [WalletsService],
})
export class WalletsModule {}
