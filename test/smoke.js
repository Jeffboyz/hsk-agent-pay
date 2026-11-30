'use strict';
/**
 * Smoke tests — run: npm test
 *  1. HMAC signing matches an independently computed known-answer value.
 *  2. The signed headers are attached by HspClient (via a stub fetch).
 *  3. End-to-end sandbox flow: wallet -> commands -> agent cycle settles
 *     in-policy mandates, holds the big one, rejects the over-cap one.
 */
const assert = require('node:assert');
const crypto = require('node:crypto');
const { HspClient, signRequest } = require('../src/hspClient');
const { MockHspClient } = require('../src/mockHsp');
const { MandateAgent } = require('../src/agent');

(async () => {
  // 1) known-answer signing
  const expected = crypto.createHmac('sha256', 'test-secret')
    .update('/users/profile/balance\nabc123nonce\n1700000000').digest('hex');
  assert.strictEqual(signRequest('test-secret', '/users/profile/balance', 'abc123nonce', '1700000000'), expected);
  console.log('ok 1 - HMAC-SHA256 signing matches known answer');

  // 2) client attaches all four auth headers, hits the documented URL
  let seen = null;
  const stubFetch = async (url, opts) => {
    seen = { url, opts };
    return { ok: true, status: 200, text: async () => JSON.stringify({ balance: 42 }) };
  };
  const client = new HspClient({ apiKey: 'k', apiSecret: 's', fetchImpl: stubFetch });
  const bal = await client.getBalance();
  assert.strictEqual(bal.balance, 42);
  assert.strictEqual(seen.url, 'https://api.hashfans.io/api/v1/users/profile/balance');
  for (const h of ['apikey', 'X-Nonce', 'X-Timestamp', 'X-Signature']) assert.ok(seen.opts.headers[h], `missing header ${h}`);
  assert.match(seen.opts.headers['X-Signature'], /^[0-9a-f]{64}$/);
  console.log('ok 2 - HspClient sends apikey + X-Nonce + X-Timestamp + X-Signature');

  // 3) sandbox end-to-end
  const mock = new MockHspClient();
  await mock.createWallet(); // balance 25.00, two seeded pending mandates (12.50 + 3.25)
  await mock.deposit(100);   // top up to 125.00 so the 60 mandate is a policy HOLD, not a funds rejection
  const agent = new MandateAgent(mock, { autoPayCap: 20, perTxCap: 100, dailyCap: 200 });
  mock.injectCommand({ from: 'whale-agent.hsk', amount: 60, memo: 'too big to auto-pay' });      // -> held
  mock.injectCommand({ from: 'rogue-agent.hsk', amount: 500, memo: 'over per-tx cap' });          // -> rejected
  const results = await agent.runCycle();
  assert.strictEqual(results.filter(r => r.action === 'settled').length, 2, 'seeded mandates settle');
  assert.strictEqual(results.filter(r => r.action === 'held').length, 1, 'big mandate held');
  assert.strictEqual(results.filter(r => r.action === 'rejected').length, 1, 'over-cap rejected');
  const after = await mock.getBalance();
  assert.strictEqual(after.balance, 125 - 12.5 - 3.25, 'balance reduced by settled mandates only');
  // operator approves the held one from the dashboard
  const held = (await mock.listCommands()).find(c => c.from === 'whale-agent.hsk');
  await agent.settle(held, { approved: true });
  assert.strictEqual((await mock.getBalance()).balance, 125 - 12.5 - 3.25 - 60);
  console.log('ok 3 - sandbox flow: settle x2, hold x1, reject x1, approve-after-topup settles');

  console.log('\nALL SMOKE TESTS PASSED');
})().catch(e => { console.error('FAIL:', e); process.exit(1); });
