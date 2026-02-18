-- Initialize database with extensions and indexes
-- This script runs automatically when the PostgreSQL container starts

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Create enum types if they don't exist
DO $$ BEGIN
    CREATE TYPE ledger_entry_type AS ENUM ('DEBIT', 'CREDIT');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE idempotency_status AS ENUM ('PROCESSING', 'SUCCESS', 'FAILED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Note: Tables are created by TypeORM synchronize in development
-- This script is for manual initialization if needed

-- Create indexes for performance (TypeORM handles basic indexes)
-- These are additional indexes for query optimization

-- Index for ledger entries by wallet and type
CREATE INDEX IF NOT EXISTS idx_ledger_entries_wallet_type 
ON ledger_entries (wallet_id, type);

-- Index for ledger entries by created_at for time-series queries
CREATE INDEX IF NOT EXISTS idx_ledger_entries_created_at 
ON ledger_entries (created_at DESC);

-- Index for idempotency keys by status
CREATE INDEX IF NOT EXISTS idx_idempotency_keys_status 
ON idempotency_keys (status);

-- Add comment to database
COMMENT ON DATABASE transactional_ledger IS 'Transactional Ledger Demo - A production-grade wallet system demonstrating double-credit prevention';
