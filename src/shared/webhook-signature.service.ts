import { Injectable, BadRequestException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';

/**
 * WebhookSignatureService
 * 
 * Simulates payment provider webhook signature verification.
 * In production, this would verify HMAC signatures from providers like Stripe, PayPal, etc.
 * 
 * Signature format: {algorithm}={signature}
 * Example: sha256=abc123def456...
 */
@Injectable()
export class WebhookSignatureService {
  /**
   * Verify webhook signature using HMAC-SHA256
   * 
   * @param payload - The raw request body
   * @param signature - The signature from the webhook header
   * @param secret - The webhook signing secret
   * @param tolerance - Maximum age of signature in seconds (default: 5 minutes)
   */
  verify(
    payload: Buffer,
    signature: string,
    secret: string,
    tolerance = 300,
  ): boolean {
    if (!signature) {
      throw new BadRequestException('Missing webhook signature');
    }

    // Parse signature format: "sha256=abc123..."
    const [algorithm, providedSignature] = signature.split('=');
    
    if (algorithm !== 'sha256') {
      throw new BadRequestException('Unsupported signature algorithm');
    }

    if (!providedSignature) {
      throw new BadRequestException('Invalid signature format');
    }

    // Extract timestamp from payload (expected in body)
    const body = JSON.parse(payload.toString());
    const timestamp = body.timestamp;

    if (!timestamp) {
      throw new BadRequestException('Missing timestamp in payload');
    }

    // Check timestamp tolerance (prevent replay attacks)
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - timestamp) > tolerance) {
      throw new BadRequestException('Webhook signature timestamp outside tolerance');
    }

    // Compute expected signature
    const signedPayload = `${timestamp}.${payload.toString()}`;
    const expectedSignature = createHmac('sha256', secret)
      .update(signedPayload)
      .digest('hex');

    // Constant-time comparison to prevent timing attacks
    const providedBuffer = Buffer.from(providedSignature, 'hex');
    const expectedBuffer = Buffer.from(expectedSignature, 'hex');

    if (providedBuffer.length !== expectedBuffer.length) {
      return false;
    }

    return timingSafeEqual(providedBuffer, expectedBuffer);
  }

  /**
   * Generate a signature for testing purposes
   * This simulates what a payment provider would send
   */
  generateTestSignature(payload: object, secret: string): {
    signature: string;
    timestamp: number;
    signedPayload: object;
  } {
    const timestamp = Math.floor(Date.now() / 1000);
    const payloadString = JSON.stringify(payload);
    const signedPayload = `${timestamp}.${payloadString}`;
    
    const signature = createHmac('sha256', secret)
      .update(signedPayload)
      .digest('hex');

    return {
      signature: `sha256=${signature}`,
      timestamp,
      signedPayload: { ...payload, timestamp },
    };
  }
}
