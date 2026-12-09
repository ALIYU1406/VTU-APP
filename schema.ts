import { boolean, check, index, integer, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const network = pgEnum('amuazu_network', ['mtn', 'airtel', 'glo', '9mobile']);
export const kind = pgEnum('amuazu_transaction_kind', ['funding', 'data']);
export const status = pgEnum('amuazu_transaction_status', ['pending', 'completed', 'failed', 'refunded']);

export const customers = pgTable('amuazu_customers', {
  id: uuid().primaryKey(),
  email: text().notNull(),
  name: text().notNull(),
  balance: integer('balance_kobo').notNull().default(0),
  suspended: boolean().notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [check('amuazu_nonnegative_balance', sql`${table.balance} >= 0`)]);

export const plans = pgTable('amuazu_plans', {
  id: uuid().primaryKey().defaultRandom(),
  network: network().notNull(),
  label: text().notNull(),
  validity: text().notNull(),
  price: integer('price_kobo').notNull(),
  active: boolean().notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [check('amuazu_positive_price', sql`${table.price} > 0`)]);

export const transactions = pgTable('amuazu_transactions', {
  id: uuid().primaryKey(),
  customerId: uuid('customer_id').notNull().references(() => customers.id),
  kind: kind().notNull(),
  status: status().notNull(),
  amount: integer('amount_kobo').notNull(),
  source: text().notNull(),
  label: text().notNull(),
  network: network(),
  phoneLast4: text('phone_last_four'),
  planId: uuid('plan_id').references(() => plans.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check('amuazu_positive_transaction', sql`${table.amount} > 0`),
  index('amuazu_customer_history').on(table.customerId, table.createdAt),
]);
