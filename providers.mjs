const paystackOrigin = 'https://api.paystack.co';

// This project is intentionally restricted to Paystack TEST mode until
// checkout and wallet-crediting have been verified end to end.
const testSecret = () => {
  const key = process.env.PAYSTACK_TEST_SECRET_KEY;
  return key?.startsWith('sk_test_') ? key : null;
};

async function paystackRequest(path, payload) {
  const secret = testSecret();
  if (!secret) throw new Error('Test checkout is unavailable');
  const response = await fetch(`${paystackOrigin}${path}`, {
    method: payload ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: payload ? JSON.stringify(payload) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  const receipt = await response.json().catch(() => null);
  if (!response.ok || receipt?.status !== true || !receipt.data) {
    throw new Error('Test checkout request failed');
  }
  return receipt.data;
}

export const paystack = {
  available: () => Boolean(testSecret()),
  async initialize({ email, amount, id, origin }) {
    const reference = `test-${id}`;
    const checkout = await paystackRequest('/transaction/initialize', {
      email, amount, currency: 'NGN', reference, callback_url: `${origin}/?funding=${id}`,
    });
    const destination = new URL(checkout.authorization_url);
    if (checkout.reference !== reference || destination.origin !== 'https://checkout.paystack.com') {
      throw new Error('Unexpected test checkout destination');
    }
    return destination.href;
  },
  async verify(entry) {
    const reference = `test-${entry.id}`;
    const receipt = await paystackRequest(`/transaction/verify/${reference}`);
    if (receipt.reference !== reference || receipt.domain !== 'test' ||
        receipt.currency !== 'NGN' || receipt.amount !== entry.amount) {
      throw new Error('Test payment verification mismatch');
    }
    if (receipt.status === 'success') return 'completed';
    return ['abandoned', 'failed', 'reversed'].includes(receipt.status) ? 'failed' : 'pending';
  },
};

const rcardsOrigin = 'https://rcards.com.ng';

function rcardsToken() {
  const token = process.env.RCARDS_API_TOKEN;
  return typeof token === 'string' && token.trim().length >= 12 ? token.trim() : null;
}

async function rcardsRequest(payload) {
  const token = rcardsToken();
  if (!token) throw new Error('Rcards is not connected: add RCARDS_API_TOKEN in Render Environment.');
  const response = await fetch(`${rcardsOrigin}/api/pay`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || result.success !== true) {
    // Never return provider response bodies because they may contain account data.
    throw new Error(result?.message && typeof result.message === 'string'
      ? `Rcards request failed: ${result.message.slice(0, 180)}`
      : `Rcards request failed (HTTP ${response.status}).`);
  }
  return result.data ?? {};
}

async function rcardsGetPlans(dataType = 'corporate', network) {
  const allowed = ['sme', 'corporate', 'bucket', 'pin'];
  if (!allowed.includes(dataType)) throw new Error('Unsupported Rcards plan category.');
  const data = await rcardsRequest({ action: 'get_plans', data_type: dataType, ...(network ? { network } : {}) });
  // Keep the vendor's original plan identifiers and price fields intact. The
  // exact nested response shape is not specified in their public documentation.
  const candidates = [
    data,
    data.plans,
    data.data,
    data.items,
    data.records,
    data.data?.plans,
    data.data?.items,
    data.data?.records,
  ];
  const plans = candidates.find(Array.isArray);
  if (!plans) throw new Error('Rcards returned an unrecognised plans format; no plans were imported.');
  return plans.filter((plan) => plan && typeof plan === 'object' && !Array.isArray(plan));
}

async function rcardsBalance() {
  return await rcardsRequest({ action: 'balance' });
}

// Plan retrieval and balance checks are documented and can be connected
// safely. Purchase fulfilment remains disabled until Rcards documents a
// transaction reference/status lookup and the exact success/failure semantics.
export const suppliers = Object.freeze({
  rcards: Object.freeze({
    name: 'Rcards',
    mode: rcardsToken() ? 'connected-read-only' : 'not-configured',
    available: () => Boolean(rcardsToken()),
    getPlans: rcardsGetPlans,
    balance: rcardsBalance,
    submit: async () => { throw new Error('Rcards purchases remain disabled until transaction verification and refund handling are implemented.'); },
  }),
  asgbyte: Object.freeze({
    name: 'ASGByte',
    mode: 'disabled-pending-official-api-contract',
    available: () => false,
    getPlans: async () => { throw new Error('ASGByte is not connected yet.'); },
    balance: async () => { throw new Error('ASGByte is not connected yet.'); },
    submit: async () => { throw new Error('ASGByte is not connected yet.'); },
  }),
});
