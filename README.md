# Transactional Ledger Demo

A production-grade transactional wallet system demonstrating **double-credit prevention**, **idempotency**, and **concurrency control** with NestJS and PostgreSQL.

This is a **technical proof of competence** for senior backend engineering roles in fintech.

## 🎯 What This Demonstrates

| Concept | Implementation |
|---------|----------------|
| **Double-Entry Ledger** | Append-only `ledger_entries` table with DEBIT/CREDIT types |
| **Idempotency** | Idempotency keys with status tracking (PROCESSING/SUCCESS/FAILED) |
| **Concurrency Control** | `SELECT FOR UPDATE` row-level locking |
| **Transaction Integrity** | Database transactions with automatic rollback |
| **Payment Webhooks** | HMAC-SHA256 signature verification |
| **Clean Architecture** | Separation of concerns (controllers, services, entities) |

## 🏗 System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                  API Layer (Fastify + Swagger)               │
│     /wallets  │  /wallets/transfer  │  /webhook/payment     │
└─────────────────────────────────────────────────────────────┘
                            │
┌─────────────────────────────────────────────────────────────┐
│                    Service Layer                             │
│   WalletsService  │  LedgerService  │  IdempotencyService   │
└─────────────────────────────────────────────────────────────┘
                            │
┌─────────────────────────────────────────────────────────────┐
│                  Infrastructure Layer                        │
│   PostgreSQL (wallets, ledger, idempotency)  │  Redis       │
└─────────────────────────────────────────────────────────────┘
```

## 🗃 Database Schema

### `wallets`
| Column | Type | Description |
|--------|------|-------------|
| `id` | UUID | Primary key |
| `balance` | DECIMAL(20,2) | Current balance |
| `created_at` | TIMESTAMP | Creation timestamp |

### `ledger_entries` (Append-Only)
| Column | Type | Description |
|--------|------|-------------|
| `id` | UUID | Primary key |
| `wallet_id` | UUID | Foreign key → wallets |
| `type` | ENUM | `DEBIT` or `CREDIT` |
| `amount` | DECIMAL(20,2) | Transaction amount |
| `reference` | VARCHAR | External reference |
| `idempotency_key` | VARCHAR | Unique constraint (nullable) |
| `metadata` | JSONB | Additional context |
| `created_at` | TIMESTAMP | Entry timestamp |

**Indexes:** `wallet_id`, `idempotency_key` (unique), `reference`

### `idempotency_keys`
| Column | Type | Description |
|--------|------|-------------|
| `id` | UUID | Primary key |
| `key` | VARCHAR | Unique idempotency key |
| `status` | ENUM | `PROCESSING`, `SUCCESS`, `FAILED` |
| `response_snapshot` | JSONB | Cached successful response |
| `created_at` | TIMESTAMP | Creation timestamp |

## 🔐 Double-Credit Prevention Strategy

Three defensive layers prevent duplicate processing:

### Layer 1: Idempotency Key

Requests include an `Idempotency-Key` header. Before processing:

1. Check if key exists with `SUCCESS` status → return cached response
2. Check if key exists with `PROCESSING` status → reject concurrent request  
3. Key doesn't exist → insert `PROCESSING` record and proceed

### Layer 2: Database Transaction + Row Locking

```typescript
await this.dataSource.transaction(async (manager) => {
  // Lock wallet row - SELECT FOR UPDATE
  const wallet = await manager.findOne(Wallet, {
    where: { id: walletId },
    lock: { mode: 'pessimistic_write' },
  });

  // Insert ledger entry (append-only)
  await manager.save('ledger_entries', {
    walletId: wallet.id,
    type: LedgerEntryType.CREDIT,
    amount,
  });

  // Update balance atomically
  await manager.update(Wallet, walletId, {
    balance: () => `balance + ${amount}`,
  });
});
```

`SELECT FOR UPDATE` ensures only one transaction can modify a wallet at a time. Other transactions block until the lock is released.

### Layer 3: Unique Constraint on Idempotency Key

```sql
CREATE UNIQUE INDEX idx_idempotency_keys_key ON idempotency_keys(key);
```

If two requests arrive at the same millisecond, the database constraint catches the duplicate. The second request fails and returns the first request's result.

## 🔄 Transfer Flow

```
POST /wallets/transfer
{
  "fromWalletId": "wallet-a",
  "toWalletId": "wallet-b",
  "amount": "100.00",
  "reference": "transfer-001"
}
```

**Transaction execution:**

1. Lock both wallets (`SELECT FOR UPDATE`)
2. Verify sufficient balance
3. Insert DEBIT ledger entry (source wallet)
4. Insert CREDIT ledger entry (destination wallet)
5. Update both balances atomically
6. Commit transaction

Both ledger entries are created in the same transaction—either both succeed or both roll back.

## 🌐 Payment Webhook Flow

```
POST /webhook/payment
Headers:
  Idempotency-Key: webhook_abc123
  Webhook-Signature: sha256=...

Body:
{
  "walletId": "wallet-xyz",
  "amount": "100.00",
  "externalReference": "pay_stripe_123",
  "timestamp": 1708272000
}
```

**Signature verification:**

```typescript
const signedPayload = `${timestamp}.${JSON.stringify(payload)}`;
const signature = createHmac('sha256', secret)
  .update(signedPayload)
  .digest('hex');
```

**Flow:**

1. Verify `Idempotency-Key` header (required)
2. Verify `Webhook-Signature` (HMAC-SHA256 with timestamp)
3. Acquire idempotency lock
4. Lock wallet row (`SELECT FOR UPDATE`)
5. Insert CREDIT ledger entry
6. Update wallet balance
7. Mark idempotency key as `SUCCESS`

## 🛠 Tech Stack

| Layer | Technology |
|-------|------------|
| **Framework** | NestJS 11 |
| **HTTP Adapter** | Fastify |
| **Database** | PostgreSQL 16 |
| **ORM** | TypeORM |
| **Cache** | Redis 7 |
| **Validation** | class-validator |
| **API Docs** | Swagger/OpenAPI |
| **Containerization** | Docker + Docker Compose |

## 🚀 Getting Started

### Prerequisites

- Node.js 20+
- pnpm (`npm install -g pnpm`)
- Docker + Docker Compose

### Quick Start

```bash
# Clone and install
git clone <repo-url>
cd transactional-ledger-demo
pnpm install

# Copy environment
cp .env.example .env.development

# Start infrastructure (PostgreSQL + Redis)
docker-compose up -d postgres redis

# Run application
pnpm run start:dev

# Access Swagger docs
open http://localhost:3000/api
```

### Full Docker Setup

```bash
# Start all services
docker-compose up -d

# View logs
docker-compose logs -f app

# Stop
docker-compose down
```

## 📡 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/wallets` | Create wallet |
| `GET` | `/wallets/:id` | Get wallet with ledger entries |
| `POST` | `/wallets/transfer` | Transfer between wallets |
| `POST` | `/webhook/payment` | Process payment webhook |

**Swagger UI:** `http://localhost:3000/api`

## 🧪 Testing

```bash
# Unit tests
pnpm run test

# Integration tests (requires PostgreSQL)
docker-compose up -d postgres
pnpm run test:e2e

# Manual testing with REST Client
# Open requests/wallets.http in VS Code
```

### Testing Idempotency

```bash
# Send same request twice with same Idempotency-Key
# Second request returns cached result without re-processing

curl -X POST http://localhost:3000/webhook/payment \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: test-idem-001" \
  -H "Webhook-Signature: sha256=..." \
  -d '{"walletId":"...","amount":"100.00","externalReference":"pay_001","timestamp":1708272000}'
```

## 📁 Project Structure

```
src/
├── config/           # Database, Redis configuration
├── wallets/          # Wallet module
│   ├── entities/     # Wallet entity
│   ├── dto/          # Request/Response DTOs
│   ├── wallets.controller.ts
│   ├── wallets.service.ts
│   └── webhook.controller.ts
├── ledger/           # Ledger module
│   ├── entities/     # LedgerEntry entity
│   └── ledger.service.ts
├── idempotency/      # Idempotency module
│   ├── entities/     # IdempotencyKey entity
│   ├── idempotency.service.ts
│   └── idempotency.module.ts
├── shared/           # Shared services
│   ├── webhook-signature.service.ts
│   └── redis.service.ts
├── app.module.ts
└── main.ts
```

## 🔍 Design Decisions

### Append-Only Ledger

Ledger entries are never updated or deleted.

- Complete audit trail for financial transactions
- Enables balance reconstruction at any point in time
- Prevents accidental or malicious data modification

### Pessimistic Locking (`SELECT FOR UPDATE`)

Financial transactions require strong consistency. Pessimistic locking:

- Acquires exclusive row locks during transactions
- Blocks concurrent modifications to the same wallet
- Provides clear failure modes (blocking vs. retry loops)
- Acceptable for wallet-scale workloads

### Persistent Idempotency Tracking

Idempotency keys stored in PostgreSQL, not just Redis:

- Survives application restarts
- Participates in database transactions
- Provides permanent audit record
- Redis used as optional cache layer

### HMAC Signature Verification

Industry-standard webhook security (Stripe, GitHub):

- Prevents replay attacks with timestamp validation
- Constant-time comparison prevents timing attacks
- Demonstrates production-ready security practices

## ⚖️ Tradeoffs

| Decision | Tradeoff |
|----------|----------|
| `SELECT FOR UPDATE` | Reduced concurrency (acceptable for wallet scale) |
| Append-only ledger | Larger database (acceptable for audit requirements) |
| Database idempotency | Slower than pure Redis (acceptable for durability) |
| Synchronous processing | Simpler architecture (async workers can be added) |

## 📝 Environment Variables

| Variable | Default |
|----------|---------|
| `PORT` | 3000 |
| `DATABASE_HOST` | localhost |
| `DATABASE_PORT` | 5432 |
| `DATABASE_USER` | postgres |
| `DATABASE_PASSWORD` | postgres |
| `DATABASE_NAME` | transactional_ledger |
| `REDIS_HOST` | localhost |
| `REDIS_PORT` | 6379 |
| `REDIS_PASSWORD` | redis |
| `WEBHOOK_SECRET` | whsec_test_secret_key |

---

**Built as a technical proof of competence for senior backend engineering roles.**

Demonstrates: PostgreSQL transactions, double-credit prevention, idempotency, race condition mitigation, payment webhook simulation, clean architecture.
