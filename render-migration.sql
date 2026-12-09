-- Safe bootstrap/upgrade migration for Render PostgreSQL. The server runs
-- equivalent IF NOT EXISTS statements automatically at startup.
DO $$ BEGIN CREATE TYPE amuazu_network AS ENUM ('mtn','airtel','glo','9mobile'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE amuazu_transaction_kind AS ENUM ('funding','data'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE amuazu_transaction_status AS ENUM ('pending','completed','failed','refunded'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE TABLE IF NOT EXISTS amuazu_customers (
  id uuid PRIMARY KEY, email text NOT NULL, name text NOT NULL,
  balance_kobo integer NOT NULL DEFAULT 0 CHECK (balance_kobo >= 0),
  suspended boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), password_hash text
);
ALTER TABLE amuazu_customers ADD COLUMN IF NOT EXISTS password_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS amuazu_customers_email_lower ON amuazu_customers (lower(email));
CREATE TABLE IF NOT EXISTS amuazu_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), network amuazu_network NOT NULL,
  label text NOT NULL, validity text NOT NULL, price_kobo integer NOT NULL CHECK (price_kobo > 0),
  active boolean NOT NULL DEFAULT true, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS amuazu_transactions (
  id uuid PRIMARY KEY, customer_id uuid NOT NULL REFERENCES amuazu_customers(id),
  kind amuazu_transaction_kind NOT NULL, status amuazu_transaction_status NOT NULL,
  amount_kobo integer NOT NULL CHECK (amount_kobo > 0), source text NOT NULL, label text NOT NULL,
  network amuazu_network, phone_last_four text, plan_id uuid REFERENCES amuazu_plans(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS amuazu_customer_history ON amuazu_transactions (customer_id, created_at);
