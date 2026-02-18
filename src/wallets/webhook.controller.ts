import {
  Controller,
  Post,
  Body,
  Headers,
  HttpCode,
  HttpStatus,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { WalletsService } from '../wallets/wallets.service';
import { PaymentWebhookDto } from '../wallets/dto/payment-webhook.dto';
import { WebhookSignatureService } from '../shared/webhook-signature.service';
import { ApiTags, ApiOperation, ApiHeader, ApiBody } from '@nestjs/swagger';

/**
 * Webhook controller for simulating external payment provider callbacks.
 * 
 * In production, this would:
 * - Verify webhook signatures from payment providers (Stripe, PayPal, etc.)
 * - Handle different event types (payment.success, payment.failed, refund, etc.)
 * - Implement retry handling with exponential backoff
 * 
 * Signature Verification:
 * - Expects Webhook-Signature header in format: sha256={signature}
 * - Payload must include timestamp field
 * - Signature is computed as: HMAC-SHA256(timestamp.payload, secret)
 */
@ApiTags('webhook')
@Controller('webhook')
export class WebhookController {
  constructor(
    private readonly walletsService: WalletsService,
    private readonly signatureService: WebhookSignatureService,
  ) {}

  /**
   * Process a payment webhook from an external provider.
   * 
   * Idempotency-Key header is REQUIRED to prevent double-credit.
   * Webhook-Signature header is REQUIRED for signature verification.
   * 
   * Payment providers typically retry webhooks multiple times if they don't
   * receive a 2xx response. The idempotency key ensures that even if the
   * webhook is received multiple times, the wallet is only credited once.
   */
  @Post('payment')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ 
    summary: 'Process payment webhook',
    description: 'Simulates receiving a payment webhook from an external provider (e.g., Stripe). Requires both Idempotency-Key and Webhook-Signature headers.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Unique key to prevent duplicate processing',
    example: 'webhook_123e4567-e89b-12d3-a456-426614174000',
  })
  @ApiHeader({
    name: 'Webhook-Signature',
    required: true,
    description: 'HMAC-SHA256 signature in format: sha256={signature}. Payload must include timestamp.',
    example: 'sha256=abc123def456...',
  })
  @ApiBody({ type: PaymentWebhookDto })
  async processPayment(
    @Body() dto: PaymentWebhookDto,
    @Headers('idempotency-key') idempotencyKey: string,
    @Headers('webhook-signature') signature: string,
    @Req() request: RawBodyRequest<FastifyRequest>,
  ) {
    if (!idempotencyKey) {
      return {
        success: false,
        error: 'Idempotency-Key header is required',
      };
    }

    if (!signature) {
      return {
        success: false,
        error: 'Webhook-Signature header is required',
      };
    }

    // Verify webhook signature
    // In development, we use a default secret. In production, this would be per-provider.
    const webhookSecret = process.env.WEBHOOK_SECRET || 'whsec_test_secret_key';
    const rawBody = request.rawBody || Buffer.from(JSON.stringify(dto));
    
    try {
      this.signatureService.verify(rawBody, signature, webhookSecret);
    } catch (error) {
      return {
        success: false,
        error: 'Invalid webhook signature',
        details: error.message,
      };
    }

    const result = await this.walletsService.processPaymentWebhook({
      walletId: dto.walletId,
      amount: parseFloat(dto.amount),
      externalReference: dto.externalReference,
      idempotencyKey,
    });

    return {
      success: true,
      ...result,
    };
  }
}
