'use strict';
/**
 * Sandbox mock of the HSP API — same interface as HspClient, no network,
 * no credentials. Lets the agent + dashboard run end-to-end offline so the
 * project is fully demonstrable before an organizer API key is issued
 * (hashfans.io -> API Key Management requires the account holder's login).
 *
 * Simulated behaviour:
 *  - a custodial agent wallet with a USDC balance on HSK testnet terms
 *  - deposits / withdrawals move the balance (min deposit 1.00, as documented)
 *  - a command inbox: other agents send payment mandates; when our agent
 *    replies with a settlement receipt, the amount leaves the wallet and a
 *    fake-but-well-formed tx hash is attached to the receipt.
 */
const crypto = require('node:crypto');

const fakeTxHash = () => '0x' + crypto.randomBytes(32).toString('hex');
const now = () => new Date().toISOString();

class MockHspClient {
  constructor() {
    this.mode = 'sandbox';
    this.wallet = null;
    this.balance = 0;
    this.commands = new Map();
    this.ledger = [];
    this._seq = 0;
    this._seed();
  }

  _seed() {
    // Two pending payment mandates from other agents + one already settled.
    this.injectCommand({
      from: 'invoice-agent.hsk',
      type: 'payment_request',
      amount: 12.5,
      currency: 'USDC',
      memo: 'Invoice #1042 — data labelling batch 7',
      requiredCapabilities: [],
    });
    this.injectCommand({
      from: 'api-meter-agent.hsk',
      type: 'payment_request',
      amount: 3.25,
      currency: 'USDC',
      memo: 'Metered API usage — 6,500 calls @ $0.0005',
      requiredCapabilities: [],
    });
    const old = this.injectCommand({
      from: 'storage-agent.hsk',
      type: 'payment_request',
      amount: 5.0,
      currency: 'USDC',
      memo: 'Pinning service — November',
      requiredCapabilities: [],
    });
    old.status = 'replied';
    old.reply = { status: 'settled', txHash: fakeTxHash(), settledAt: now() };
  }

  /** Test/dashboard helper: a counterparty agent sends us a payment mandate. */
  injectCommand({ from, type = 'payment_request', amount, currency = 'USDC', memo = '', requiredCapabilities = [] }) {
    const id = `cmd_${++this._seq}_${crypto.randomBytes(3).toString('hex')}`;
    const cmd = {
      id, from, type, amount, currency, memo, requiredCapabilities,
      status: 'pending', createdAt: now(), reply: null,
    };
    this.commands.set(id, cmd);
    return cmd;
  }

  async createWallet() {
    if (!this.wallet) {
      this.wallet = { address: '0x' + crypto.randomBytes(20).toString('hex'), network: 'HSK Testnet (chainId 197)' };
      this.balance = 25.0; // sandbox starter balance so the demo can settle immediately
      this.ledger.push({ kind: 'wallet_created', at: now(), address: this.wallet.address });
    }
    return { wallet: this.wallet, balance: this.balance };
  }

  async getBalance() {
    if (!this.wallet) await this.createWallet();
    return { balance: this.balance, currency: 'USDC', wallet: this.wallet };
  }

  async deposit(amount) {
    if (!this.wallet) await this.createWallet();
    const amt = Number(amount);
    if (!(amt >= 1)) throw new Error('Minimum deposit is 1.00');
    this.balance = +(this.balance + amt).toFixed(6);
    const txHash = fakeTxHash();
    this.ledger.push({ kind: 'deposit', amount: amt, txHash, at: now() });
    return { balance: this.balance, txHash };
  }

  async withdraw(amount) {
    const amt = Number(amount);
    if (!(amt > 0)) throw new Error('Withdraw amount must be positive');
    if (amt > this.balance) throw new Error('Insufficient balance');
    this.balance = +(this.balance - amt).toFixed(6);
    const txHash = fakeTxHash();
    this.ledger.push({ kind: 'withdraw', amount: amt, txHash, at: now() });
    return { balance: this.balance, txHash };
  }

  async listCommands() {
    return [...this.commands.values()];
  }

  async getCommand(id) {
    const cmd = this.commands.get(id);
    if (!cmd) throw new Error(`Unknown command ${id}`);
    return cmd;
  }

  async replyCommand(id, reply) {
    const cmd = await this.getCommand(id);
    if (cmd.status === 'replied') throw new Error(`Command ${id} already replied`);
    if (reply && reply.status === 'settled') {
      if (cmd.amount > this.balance) throw new Error('Insufficient balance to settle');
      this.balance = +(this.balance - cmd.amount).toFixed(6);
      reply = { ...reply, txHash: reply.txHash || fakeTxHash(), settledAt: now() };
      this.ledger.push({ kind: 'payment', commandId: id, to: cmd.from, amount: cmd.amount, txHash: reply.txHash, at: now() });
    }
    cmd.status = 'replied';
    cmd.reply = reply;
    return cmd;
  }
}

module.exports = { MockHspClient };
