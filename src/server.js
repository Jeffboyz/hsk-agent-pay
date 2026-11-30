'use strict';
/**
 * Demo server for hsk-agent-pay.
 *
 *   node src/server.js            -> http://localhost:4173
 *
 * Serves the dashboard (public/) and a small JSON API the dashboard uses.
 * Mode selection:
 *   - HSP_API_KEY + HSP_API_SECRET set  -> live HSP API client
 *   - otherwise                         -> built-in sandbox mock (no keys needed)
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { HspClient } = require('./hspClient');
const { MockHspClient } = require('./mockHsp');
const { MandateAgent } = require('./agent');

const PORT = process.env.PORT || 4173;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const live = Boolean(process.env.HSP_API_KEY && process.env.HSP_API_SECRET);
const client = live
  ? new HspClient({ apiKey: process.env.HSP_API_KEY, apiSecret: process.env.HSP_API_SECRET, baseUrl: process.env.HSP_BASE_URL })
  : new MockHspClient();
const agent = new MandateAgent(client, {
  autoPayCap: Number(process.env.AGENT_AUTO_PAY_CAP || 20),
  perTxCap: Number(process.env.AGENT_PER_TX_CAP || 100),
  dailyCap: Number(process.env.AGENT_DAILY_CAP || 200),
});

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = '';
    req.on('data', (c) => { buf += c; if (buf.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(buf ? JSON.parse(buf) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

async function state() {
  const bal = await client.getBalance();
  const commands = await client.listCommands();
  return {
    mode: live ? 'live' : 'sandbox',
    wallet: bal.wallet || null,
    balance: bal.balance,
    currency: bal.currency || 'USDC',
    commands,
    audit: agent.audit,
    policy: agent.policy,
    spentToday: agent.spentToday,
    ledger: client.ledger || [],
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname === '/api/state') return sendJson(res, 200, await state());
    if (url.pathname === '/api/cycle' && req.method === 'POST') {
      const results = await agent.runCycle();
      return sendJson(res, 200, { results, state: await state() });
    }
    if (url.pathname === '/api/deposit' && req.method === 'POST') {
      const { amount } = await readBody(req);
      return sendJson(res, 200, { result: await client.deposit(amount), state: await state() });
    }
    if (url.pathname === '/api/withdraw' && req.method === 'POST') {
      const { amount } = await readBody(req);
      return sendJson(res, 200, { result: await client.withdraw(amount), state: await state() });
    }
    if (url.pathname === '/api/inject' && req.method === 'POST') {
      if (live || typeof client.injectCommand !== 'function') return sendJson(res, 400, { error: 'inject is sandbox-only' });
      const body = await readBody(req);
      const cmd = client.injectCommand(body);
      return sendJson(res, 200, { command: cmd, state: await state() });
    }
    if (url.pathname === '/api/approve' && req.method === 'POST') {
      const { id } = await readBody(req);
      const cmd = await client.getCommand(id);
      await agent.settle(cmd, { approved: true });
      return sendJson(res, 200, { state: await state() });
    }
    if (url.pathname === '/api/reject' && req.method === 'POST') {
      const { id } = await readBody(req);
      const cmd = await client.getCommand(id);
      await agent.reject(cmd, 'rejected by operator from dashboard');
      return sendJson(res, 200, { state: await state() });
    }
    // static files
    const file = url.pathname === '/' ? '/index.html' : url.pathname;
    const full = path.join(PUBLIC_DIR, path.normalize(file));
    if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full)) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  } catch (e) {
    sendJson(res, 500, { error: e.message });
  }
});

server.listen(PORT, async () => {
  await client.createWallet().catch(() => {});
  console.log(`hsk-agent-pay dashboard: http://localhost:${PORT}  (mode: ${live ? 'LIVE HSP API' : 'SANDBOX mock'})`);
});
