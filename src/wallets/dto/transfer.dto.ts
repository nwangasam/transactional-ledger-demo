import { IsString, IsUUID, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class TransferDto {
  @ApiProperty({ description: 'Source wallet ID', example: '123e4567-e89b-12d3-a456-426614174000' })
  @IsUUID()
  fromWalletId: string;

  @ApiProperty({ description: 'Destination wallet ID', example: '987fcdeb-51d2-43ab-c210-987654321000' })
  @IsUUID()
  toWalletId: string;

  @ApiProperty({ description: 'Transfer amount (positive number)', example: '100.00' })
  @Min(0.01)
  @IsString()
  amount: string;

  @ApiProperty({ description: 'Reference identifier for this transfer', example: 'transfer_001' })
  @IsString()
  reference: string;
}
