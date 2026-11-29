const paystackOrigin = 'https://api.paystack.co';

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
  const receipt = await response.json();
  if (!response.ok || receipt.status !== true || !receipt.data) throw new Error('Test checkout request failed');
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
    if (receipt.reference !== reference || receipt.domain !== 'test' || receipt.currency !== 'NGN' || receipt.amount !== entry.amount) {
      throw new Error('Test payment verification mismatch');
    }
    if (receipt.status === 'success') return 'completed';
    return ['abandoned', 'failed', 'reversed'].includes(receipt.status) ? 'failed' : 'pending';
  },
};

export const suppliers = Object.freeze({
  rcards: Object.freeze({ name: 'Rcards', mode: 'disabled', submit: disabledSupplier }),
  asgbyte: Object.freeze({ name: 'ASGByte', mode: 'disabled', submit: disabledSupplier }),
});

async function disabledSupplier() {
  throw new Error('Supplier fulfillment is disabled pending verification');
}
