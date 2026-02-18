import { IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateWalletDto {
  @ApiPropertyOptional({ description: 'Optional wallet name or identifier', example: 'Main Wallet' })
  @IsOptional()
  @IsString()
  readonly name?: string;
}

export class WalletResponseDto {
  @ApiProperty({ description: 'Wallet unique identifier', example: '123e4567-e89b-12d3-a456-426614174000' })
  id: string;

  @ApiProperty({ description: 'Current wallet balance', example: '1000.00' })
  balance: string;

  @ApiProperty({ description: 'Wallet creation timestamp', example: '2024-01-15T10:30:00Z' })
  createdAt: Date;
}
