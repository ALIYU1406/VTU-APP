import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHmac, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { paystack, suppliers } from './providers.mjs';

const { Pool } = pg;
const scrypt = promisify(scryptCallback);
const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, 'public');
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('render.com')
    ? { rejectUnauthorized: false }
    : undefined,
  max: 5,
  connectionTimeoutMillis: 10000
});

const secret = process.env.SESSION_SECRET;
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
if (!secret || secret.length < 32) {
  throw new Error('SESSION_SECRET must be set to a random value of at least 32 characters.');
}

const cookieName = 'amuazu_session';
const networks = ['mtn', 'airtel', 'glo', '9mobile'];
const uuid = v => typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

const json = (res, status, data, headers = {}) => {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  res.end(JSON.stringify(data));
};

const fail = (status, message) =>
  Object.assign(new Error(message), { status });

function cookie(req) {
  return Object.fromEntries(
    (req.headers.cookie || '')
      .split(';')
      .map(v => v.trim().split(/=(.*)/s).slice(0, 2))
      .filter(x => x.length === 2)
      .map(([k, v]) => [k, decodeURIComponent(v)])
  )[cookieName];
}

function sign(value) {
  return createHmac('sha256', secret)
    .update(value)
    .digest('base64url');
}

function makeSession(userId) {
  const payload = Buffer.from(JSON.stringify({
    sub: userId,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000
  })).toString('base64url');

  return `${payload}.${sign(payload)}`;
}

function readSession(token) {
  try {
    if (typeof token !== 'string') return null;
    const [payload, mac] = token.split('.');
    if (!payload || !mac) return null;

    const expected = Buffer.from(sign(payload));
    const actual = Buffer.from(mac);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return null;
    }

    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() ? data.sub : null;
  } catch {
    return null;
  }
}

const cookieHeader = (value, maxAge = 604800) =>
  `${cookieName}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

const mapTx = r => r && ({
  id: r.id,
  customerId: r.customer_id,
  kind: r.kind,
  status: r.status,
  amount: r.amount_kobo,
  source: r.source,
  label: r.label,
  network: r.network,
  phoneLast4: r.phone_last_four,
  planId: r.plan_id,
  createdAt: r.created_at
});

async function body(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 8192) throw fail(413, 'Request is too large.');
  }
  try {
    return JSON.parse(raw || '{}');
  } catch {
    throw fail(400, 'Invalid request.');
  }
}

async function passwordHash(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

async function passwordMatches(password, encoded) {
  if (!encoded) return false;
  const [saltHex, keyHex] = encoded.split(':');
  if (!saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

async function ensureSchema() {
  await pool.query(`
    DO $$ BEGIN
      CREATE TYPE amuazu_network AS ENUM ('mtn','airtel','glo','9mobile');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$
  `);
  await pool.query(`
    DO $$ BEGIN
      CREATE TYPE amuazu_transaction_kind AS ENUM ('funding','data');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$
  `);
  await pool.query(`
    DO $$ BEGIN
      CREATE TYPE amuazu_transaction_status AS ENUM ('pending','completed','failed','refunded');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS amuazu_customers (
      id uuid PRIMARY KEY,
      email text NOT NULL,
      name text NOT NULL,
      balance_kobo integer NOT NULL DEFAULT 0 CHECK (balance_kobo >= 0),
      suspended boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      password_hash text
    )
  `);
  await pool.query(`
    ALTER TABLE amuazu_customers
    ADD COLUMN IF NOT EXISTS password_hash text
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS amuazu_customers_email_lower
    ON amuazu_customers (lower(email))
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS amuazu_plans (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      network amuazu_network NOT NULL,
      label text NOT NULL,
      validity text NOT NULL,
      price_kobo integer NOT NULL CHECK (price_kobo > 0),
      active boolean NOT NULL DEFAULT true,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS amuazu_transactions (
      id uuid PRIMARY KEY,
      customer_id uuid NOT NULL REFERENCES amuazu_customers(id),
      kind amuazu_transaction_kind NOT NULL,
      status amuazu_transaction_status NOT NULL,
      amount_kobo integer NOT NULL CHECK (amount_kobo > 0),
      source text NOT NULL,
      label text NOT NULL,
      network amuazu_network,
      phone_last_four text,
      plan_id uuid REFERENCES amuazu_plans(id),
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS amuazu_customer_history
    ON amuazu_transactions (customer_id, created_at)
  `);
}

async function currentUser(req) {
  const id = readSession(cookie(req));
  if (!id) throw fail(401, 'Sign in to continue.');

  const { rows } = await pool.query(
    'SELECT id,email,name,balance_kobo AS balance,suspended,created_at AS "createdAt" FROM amuazu_customers WHERE id=$1',
    [id]
  );
  const user = rows[0];
  if (!user) throw fail(401, 'Sign in again to continue.');
  if (user.suspended) throw fail(403, 'This account is suspended.');

  user.admin = Boolean(
    process.env.ADMIN_EMAIL &&
    user.email.toLowerCase() === process.env.ADMIN_EMAIL.toLowerCase()
  );
  return user;
}

async function api(req, res, url) {
  const method = req.method;
  const route = url.pathname.replace(/^\/api/, '');

  if (method === 'POST') {
    if (req.headers['sec-fetch-site'] === 'cross-site') {
      throw fail(403, 'This request was not accepted.');
    }
    const origin = req.headers.origin;
    if (origin && origin !== `https://${req.headers.host}` &&
        origin !== `http://${req.headers.host}`) {
      throw fail(403, 'This request was not accepted.');
    }
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
      throw fail(415, 'Expected JSON.');
    }
  }

  if (method === 'GET' && route === '/health') {
    return json(res, 200, { ok: true });
  }
  if (method === 'GET' && route === '/public') {
    return json(res, 200, { paystackTest: paystack.available() });
  }

  if (method === 'POST' &&
      ['/auth/register', '/auth/login', '/auth/logout'].includes(route)) {
    const data = await body(req);

    if (route === '/auth/logout') {
      return json(res, 200, { ok: true }, {
        'Set-Cookie': cookieHeader('', 0)
      });
    }

    const email = String(data.email || '').trim().toLowerCase();
    const password = String(data.password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        email.length > 254 || password.length < 8 || password.length > 128) {
      throw fail(400, 'Enter a valid email and a password of at least 8 characters.');
    }

    if (route === '/auth/register') {
      const name = String(data.name || '').trim();
      if (!name || name.length > 100) throw fail(400, 'Enter your full name.');

      const hash = await passwordHash(password);
      const id = randomUUID();
      try {
        await pool.query(
          'INSERT INTO amuazu_customers (id,email,name,password_hash) VALUES ($1,$2,$3,$4)',
          [id, email, name, hash]
        );
      } catch (e) {
        if (e.code === '23505') {
          throw fail(409, 'An account with this email already exists.');
        }
        throw e;
      }
      return json(res, 201, { user: { id, email, name } }, {
        'Set-Cookie': cookieHeader(makeSession(id))
      });
    }

    const { rows } = await pool.query(
      'SELECT id,email,name,password_hash FROM amuazu_customers WHERE lower(email)=lower($1) LIMIT 1',
      [email]
    );
    if (!rows[0] || !(await passwordMatches(password, rows[0].password_hash))) {
      throw fail(401, 'Email or password is incorrect.');
    }
    return json(res, 200, {
      user: { id: rows[0].id, email: rows[0].email, name: rows[0].name }
    }, {
      'Set-Cookie': cookieHeader(makeSession(rows[0].id))
    });
  }

  const user = await currentUser(req);

  if (method === 'GET' && route === '/session') {
    return json(res, 200, {
      user: { id: user.id, email: user.email, name: user.name }
    });
  }

  if (method === 'GET' && route === '/account') {
    const [history, catalog] = await Promise.all([
      pool.query(
        'SELECT * FROM amuazu_transactions WHERE customer_id=$1 ORDER BY created_at DESC LIMIT 100',
        [user.id]
      ),
      pool.query(
        'SELECT id,network,label,validity,price_kobo AS price,active,updated_at AS "updatedAt" FROM amuazu_plans WHERE active=true ORDER BY network,price_kobo LIMIT 200'
      )
    ]);
    return json(res, 200, {
      customer: user,
      history: history.rows.map(mapTx),
      plans: catalog.rows,
      admin: user.admin,
      paystackTest: paystack.available()
    });
  }

  if (method === 'GET' && route === '/admin/overview') {
    if (!user.admin) throw fail(403, 'Administrator access is required.');
    const [accounts, catalog, history] = await Promise.all([
      pool.query(
        'SELECT id,email,name,balance_kobo AS balance,suspended,created_at AS "createdAt" FROM amuazu_customers ORDER BY created_at DESC LIMIT 100'
      ),
      pool.query(
        'SELECT id,network,label,validity,price_kobo AS price,active,updated_at AS "updatedAt" FROM amuazu_plans ORDER BY updated_at DESC LIMIT 200'
      ),
      pool.query(
        'SELECT * FROM amuazu_transactions ORDER BY created_at DESC LIMIT 100'
      )
    ]);
    return json(res, 200, {
      accounts: accounts.rows,
      plans: catalog.rows,
      history: history.rows.map(mapTx),
      suppliers: Object.values(suppliers).map(({ name, mode }) => ({ name, mode }))
    });
  }

  if (method === 'GET' && route === '/admin/providers/rcards/balance') {
    if (!user.admin) throw fail(403, 'Administrator access is required.');
    try {
      const balance = await suppliers.rcards.balance();
      return json(res, 200, { provider: 'Rcards', balance });
    } catch (error) {
      throw fail(502, error.message || 'Rcards balance lookup failed.');
    }
  }

  if (method === 'GET' && route === '/admin/providers/rcards/plans') {
    if (!user.admin) throw fail(403, 'Administrator access is required.');
    const dataType = url.searchParams.get('data_type') || 'corporate';
    const network = url.searchParams.get('network') || undefined;
    if (network && !['MTN', 'AIRTEL', 'GLO', '9MOBILE', 'MTN-CG'].includes(network.toUpperCase())) {
      throw fail(400, 'Unsupported Rcards network.');
    }
    try {
      const plans = await suppliers.rcards.getPlans(dataType, network?.toUpperCase());
      return json(res, 200, {
        provider: 'Rcards',
        dataType,
        network: network?.toUpperCase() || null,
        plans
      });
    } catch (error) {
      throw fail(502, error.message || 'Rcards plan lookup failed.');
    }
  }

  if (method !== 'POST') throw fail(404, 'Not found.');
  const data = await body(req);

  if (route === '/fund') {
    const { amount, id } = data;
    if (!uuid(id) || !Number.isSafeInteger(amount) ||
        amount < 10000 || amount > 10000000) {
      throw fail(400, 'Enter an amount between ₦100 and ₦100,000.');
    }
    if (!paystack.available()) {
      throw fail(503, 'Wallet funding is temporarily unavailable. Paystack test credentials are not configured.');
    }

    const entry = await pool.query(`
      INSERT INTO amuazu_transactions
        (id,customer_id,kind,status,amount_kobo,source,label)
      VALUES ($1,$2,'funding','pending',$3,'paystack_test','Wallet funding')
      ON CONFLICT (id) DO NOTHING
      RETURNING *
    `, [id, user.id, amount]);

    if (!entry.rows[0]) throw fail(409, 'This funding reference is already in use.');

    try {
      const origin = `https://${req.headers.host}`;
      const checkoutUrl = await paystack.initialize({
        email: user.email,
        amount,
        id,
        origin
      });
      return json(res, 200, {
        entry: mapTx(entry.rows[0]),
        checkoutUrl
      });
    } catch (error) {
      await pool.query(
        "UPDATE amuazu_transactions SET status='failed' WHERE id=$1 AND status='pending'",
        [id]
      );
      throw error;
    }
  }

  if (route === '/fund/verify') {
    if (!uuid(data.id)) throw fail(400, 'Invalid funding reference.');

    const { rows } = await pool.query(
      "SELECT * FROM amuazu_transactions WHERE id=$1 AND customer_id=$2 AND source='paystack_test'",
      [data.id, user.id]
    );
    const entry = rows[0];
    if (!entry) throw fail(404, 'Funding reference not found.');
    if (entry.status !== 'pending') {
      return json(res, 200, { entry: mapTx(entry) });
    }

    const status = await paystack.verify({
      id: entry.id,
      amount: entry.amount_kobo
    });

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'SELECT balance_kobo FROM amuazu_customers WHERE id=$1 FOR UPDATE',
        [user.id]
      );
      const current = await client.query(
        'SELECT * FROM amuazu_transactions WHERE id=$1 FOR UPDATE',
        [data.id]
      );

      if (current.rows[0].status === 'pending') {
        if (status === 'completed') {
          await client.query(
            'UPDATE amuazu_customers SET balance_kobo=balance_kobo+$1 WHERE id=$2',
            [entry.amount_kobo, user.id]
          );
        }
        await client.query(
          'UPDATE amuazu_transactions SET status=$1 WHERE id=$2',
          [status, data.id]
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    const settled = await pool.query(
      'SELECT * FROM amuazu_transactions WHERE id=$1',
      [data.id]
    );
    return json(res, 200, { entry: mapTx(settled.rows[0]) });
  }

  if (route === '/orders') {
    throw fail(503, 'Data purchases are not enabled yet. Your wallet has not been charged.');
  }

  if (route.startsWith('/admin/')) {
    if (!user.admin) throw fail(403, 'Administrator access is required.');

    if (route === '/admin/plan') {
      const { id, network, label, validity, price, active } = data;
      if ((id !== null && !uuid(id)) ||
          !networks.includes(network) ||
          !Number.isSafeInteger(price) || price < 1 ||
          typeof label !== 'string' || !label.trim() || label.length > 80 ||
          typeof validity !== 'string' || !validity.trim() || validity.length > 48 ||
          typeof active !== 'boolean') {
        throw fail(400, 'Enter valid plan details.');
      }

      const result = id
        ? await pool.query(
          'UPDATE amuazu_plans SET network=$1,label=$2,validity=$3,price_kobo=$4,active=$5,updated_at=now() WHERE id=$6 RETURNING id,network,label,validity,price_kobo AS price,active',
          [network, label.trim(), validity.trim(), price, active, id]
        )
        : await pool.query(
          'INSERT INTO amuazu_plans (network,label,validity,price_kobo,active) VALUES ($1,$2,$3,$4,$5) RETURNING id,network,label,validity,price_kobo AS price,active',
          [network, label.trim(), validity.trim(), price, active]
        );

      if (!result.rows[0]) throw fail(404, 'Plan not found.');
      return json(res, 200, { plan: result.rows[0] });
    }

    if (route === '/admin/customer') {
      if (!uuid(data.id) || data.id === user.id || typeof data.suspended !== 'boolean') {
        throw fail(400, 'Invalid customer update.');
      }
      const result = await pool.query(
        'UPDATE amuazu_customers SET suspended=$1 WHERE id=$2 RETURNING id',
        [data.suspended, data.id]
      );
      if (!result.rows[0]) throw fail(404, 'Customer not found.');
      return json(res, 200, { ok: true });
    }

    if (route === '/admin/refund') {
      if (!uuid(data.id)) throw fail(400, 'Invalid order reference.');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await client.query(
          "SELECT * FROM amuazu_transactions WHERE id=$1 AND kind='data' AND source='simulation' FOR UPDATE",
          [data.id]
        );
        const entry = result.rows[0];

        if (!entry) throw fail(404, 'Simulated order not found.');
        if (entry.status === 'refunded') {
          await client.query('COMMIT');
          return json(res, 200, { entry: mapTx(entry) });
        }
        if (entry.status !== 'completed') {
          throw fail(409, 'Only completed orders can be refunded.');
        }

        await client.query(
          'UPDATE amuazu_customers SET balance_kobo=balance_kobo+$1 WHERE id=$2',
          [entry.amount_kobo, entry.customer_id]
        );
        const updated = await client.query(
          "UPDATE amuazu_transactions SET status='refunded' WHERE id=$1 RETURNING *",
          [data.id]
        );
        await client.query('COMMIT');
        return json(res, 200, { entry: mapTx(updated.rows[0]) });
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
  }

  throw fail(404, 'Not found.');
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');

    if (url.pathname.startsWith('/api/')) {
      return await api(req, res, url);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return json(res, 405, { error: 'Method not allowed.' });
    }

    let requested = decodeURIComponent(url.pathname);
    if (requested === '/' || requested.endsWith('/')) {
      requested += 'index.html';
    }

    const file = path.resolve(publicDir, '.' + requested);
    if (!file.startsWith(publicDir + path.sep)) {
      throw fail(403, 'Forbidden');
    }

    let data;
    try {
      data = await readFile(file);
    } catch {
      data = await readFile(path.join(publicDir, 'index.html'));
    }

    res.writeHead(200, {
      'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
      'Cache-Control': path.extname(file) === '.html'
        ? 'no-cache'
        : 'public, max-age=3600'
    });

    if (req.method === 'HEAD') return res.end();
    res.end(data);
  } catch (error) {
    console.error(error);
    json(
      res,
      error.status || 500,
      { error: error.status ? error.message : 'Something went wrong. Please try again.' }
    );
  }
});

const port = Number(process.env.PORT) || 10000;
await ensureSchema();
server.listen(port, '0.0.0.0', () => {
  console.log(`A/Muazu server listening on ${port}`);
});
