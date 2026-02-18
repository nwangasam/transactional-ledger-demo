import { IsPositive, IsString, IsUUID, IsInt } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PaymentWebhookDto {
  @ApiProperty({ description: 'The wallet ID to credit', example: '123e4567-e89b-12d3-a456-426614174000' })
  @IsUUID()
  walletId: string;

  @ApiProperty({ description: 'The payment amount', example: '100.00' })
  @IsPositive()
  @IsString()
  amount: string;

  @ApiProperty({ description: 'External payment reference from provider', example: 'pay_abc123' })
  @IsString()
  externalReference: string;

  @ApiPropertyOptional({ description: 'Payment provider name', example: 'stripe' })
  @IsString()
  provider?: string;
}
