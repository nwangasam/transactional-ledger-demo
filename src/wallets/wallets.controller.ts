import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Headers,
  HttpStatus,
} from '@nestjs/common';
import { WalletsService } from './wallets.service';
import { CreateWalletDto, WalletResponseDto } from './dto/wallet.dto';
import { TransferDto } from './dto/transfer.dto';
import { PaymentWebhookDto } from './dto/payment-webhook.dto';
import { ApiTags, ApiOperation, ApiHeader, ApiBody, ApiResponse } from '@nestjs/swagger';

@ApiTags('wallets')
@Controller('wallets')
export class WalletsController {
  constructor(private readonly walletsService: WalletsService) {}

  /**
   * Create a new wallet
   */
  @Post()
  @ApiOperation({ summary: 'Create a new wallet', description: 'Creates a new wallet with zero balance' })
  @ApiResponse({ status: 201, description: 'Wallet created successfully', type: WalletResponseDto })
  async create(@Body() _dto: CreateWalletDto): Promise<WalletResponseDto> {
    const wallet = await this.walletsService.create();
    return {
      id: wallet.id,
      balance: wallet.balance.toString(),
      createdAt: wallet.createdAt,
    };
  }

  /**
   * Get wallet by ID with balance and recent ledger entries
   */
  @Get(':id')
  @ApiOperation({ summary: 'Get wallet by ID', description: 'Retrieves wallet details including balance and recent ledger entries' })
  @ApiResponse({ status: 200, description: 'Wallet found' })
  @ApiResponse({ status: 404, description: 'Wallet not found' })
  async findById(
    @Param('id') id: string,
  ): Promise<WalletResponseDto & { ledgerEntries?: any[] }> {
    const wallet = await this.walletsService.findById(id);
    return {
      id: wallet.id,
      balance: wallet.balance.toString(),
      createdAt: wallet.createdAt,
      ledgerEntries: wallet.ledgerEntries?.map((entry) => ({
        id: entry.id,
        type: entry.type,
        amount: entry.amount.toString(),
        reference: entry.reference,
        createdAt: entry.createdAt,
      })),
    };
  }

  /**
   * Process internal transfer between wallets
   * 
   * Idempotency-Key header is optional but recommended for retries
   */
  @Post('transfer')
  @ApiOperation({ 
    summary: 'Transfer funds between wallets',
    description: 'Atomically transfers funds from one wallet to another. Uses SELECT FOR UPDATE to prevent race conditions.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Optional unique key to ensure idempotent requests',
    example: 'transfer_123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiBody({ type: TransferDto })
  @ApiResponse({ status: 201, description: 'Transfer completed successfully' })
  @ApiResponse({ status: 400, description: 'Insufficient balance or invalid request' })
  @ApiResponse({ status: 404, description: 'Wallet not found' })
  async transfer(
    @Body() dto: TransferDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const result = await this.walletsService.transfer({
      fromWalletId: dto.fromWalletId,
      toWalletId: dto.toWalletId,
      amount: parseFloat(dto.amount),
      reference: dto.reference,
      idempotencyKey,
    });

    return {
      success: true,
      ...result,
    };
  }
}
