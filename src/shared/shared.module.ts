import { Module } from '@nestjs/common';
import { WebhookSignatureService } from './webhook-signature.service';
import { RedisService } from './redis.service';

@Module({
  providers: [WebhookSignatureService, RedisService],
  exports: [WebhookSignatureService, RedisService],
})
export class SharedModule {}
