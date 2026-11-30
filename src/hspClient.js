'use strict';
/**
 * HSP API client — HashFans / HashKey Settlement Platform agent API.
 *
 * Implements the authentication scheme documented for the HSP API
 * (https://developer.hashkeychain.com/docs/hsp/api/index.html):
 *
 *   Base URL : https://api.hashfans.io/api/v1
 *   Headers  : apikey: <API_KEY>
 *              X-Nonce: <unique random string per request>
 *              X-Timestamp: <unix seconds>
 *              X-Signature: hex( HMAC-SHA256(apiSecret,
 *                              "/{endpoint}\n{nonce}\n{timestamp}") )
 *
 * Endpoints used:
 *   GET  /users/profile/balance          -> wallet balance
 *   POST /users/profile/wallet           -> create / fetch the agent wallet
 *   POST /users/profile/wallet/deposit   -> deposit funds (min 1.00)
 *   POST /users/profile/wallet/withdraw  -> withdraw funds
 *   GET  /commands                       -> pending agent commands (payment mandates)
 *   GET  /commands/{id}                  -> one command
 *   POST /commands/{id}/reply            -> answer a command with a result/receipt
 *
 * No secrets are hard-coded: key + secret come from the environment.
 */
const crypto = require('node:crypto');

const DEFAULT_BASE_URL = 'https://api.hashfans.io/api/v1';

function signRequest(apiSecret, endpointPath, nonce, timestamp) {
  const payload = `${endpointPath}\n${nonce}\n${timestamp}`;
  return crypto.createHmac('sha256', apiSecret).update(payload).digest('hex');
}

class HspClient {
  /**
   * @param {object} opts
   * @param {string} opts.apiKey
   * @param {string} opts.apiSecret
   * @param {string} [opts.baseUrl]
   * @param {Function} [opts.fetchImpl] injectable fetch (tests)
   */
  constructor({ apiKey, apiSecret, baseUrl = DEFAULT_BASE_URL, fetchImpl } = {}) {
    if (!apiKey || !apiSecret) {
      throw new Error('HspClient requires apiKey and apiSecret (set HSP_API_KEY / HSP_API_SECRET)');
    }
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.fetch = fetchImpl || globalThis.fetch;
    if (!this.fetch) throw new Error('No fetch implementation available (Node 18+ required)');
  }

  buildHeaders(endpointPath) {
    const nonce = crypto.randomBytes(16).toString('hex');
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = signRequest(this.apiSecret, endpointPath, nonce, timestamp);
    return {
      apikey: this.apiKey,
      'X-Nonce': nonce,
      'X-Timestamp': timestamp,
      'X-Signature': signature,
      'Content-Type': 'application/json',
    };
  }

  async request(method, endpointPath, body) {
    const url = `${this.baseUrl}${endpointPath}`;
    const res = await this.fetch(url, {
      method,
      headers: this.buildHeaders(endpointPath),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
    if (!res.ok) {
      const err = new Error(`HSP API ${method} ${endpointPath} failed: HTTP ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  // ---- Wallet ------------------------------------------------------------
  getBalance() { return this.request('GET', '/users/profile/balance'); }
  createWallet() { return this.request('POST', '/users/profile/wallet', {}); }
  deposit(amount) { return this.request('POST', '/users/profile/wallet/deposit', { amount }); }
  withdraw(amount) { return this.request('POST', '/users/profile/wallet/withdraw', { amount }); }

  // ---- Commands (payment mandates from other agents / users) -------------
  listCommands() { return this.request('GET', '/commands'); }
  getCommand(id) { return this.request('GET', `/commands/${encodeURIComponent(id)}`); }
  replyCommand(id, reply) { return this.request('POST', `/commands/${encodeURIComponent(id)}/reply`, reply); }
}

module.exports = { HspClient, signRequest, DEFAULT_BASE_URL };
