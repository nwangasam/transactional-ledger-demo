import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      logger: true,
      bodyLimit: 1048576, // 1MB limit
    }),
  );

  // Enable raw body for webhook verification
  app.register(import('fastify-raw-body'), {
    field: 'rawBody',
    global: false,
    encoding: 'utf8' as BufferEncoding,
    runFirst: true,
  });

  const configService = app.get(ConfigService);

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // CORS for local development
  app.enableCors({
    origin: process.env.NODE_ENV === 'production' ? false : '*',
  });

  // Swagger/OpenAPI documentation at /api
  const config = new DocumentBuilder()
    .setTitle('Transactional Ledger API')
    .setDescription(
      'A production-grade transactional wallet system demonstrating double-credit prevention, idempotency, and concurrency control.',
    )
    .setVersion('1.0')
    .addTag('wallets', 'Wallet management operations')
    .addTag('ledger', 'Ledger entry operations')
    .addTag('webhook', 'Payment webhook simulation')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
    },
  });

  const port = (configService.get('PORT') as number) || 3000;
  await app.listen(port, '0.0.0.0');
  
  console.log(`🚀 Application is running on: http://localhost:${port}`);
  console.log(`📚 Swagger documentation: http://localhost:${port}/api`);
}

bootstrap();
