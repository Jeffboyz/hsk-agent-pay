'use strict';
/**
 * MandateAgent — an autonomous payment agent for HSP (Track 2:
 * Agent Payments & A2A Settlement).
 *
 * Loop:
 *   1. Poll GET /commands for payment mandates sent by other agents.
 *   2. Evaluate each mandate against the SpendGuard policy:
 *        - per-transaction cap
 *        - daily cumulative cap
 *        - optional counterparty allowlist
 *        - sufficient balance
 *   3. Mandates inside policy are settled immediately: the agent replies to
 *      the command with a settlement receipt (Intent -> Settlement ->
 *      Verification, mirroring the HSP flow in the HashFans developer guide).
 *      Mandates outside policy are rejected with a machine-readable reason,
 *      or held for human approval when they only exceed the auto-pay cap.
 *   4. Every decision is written to an in-memory audit log the dashboard shows.
 */
class MandateAgent {
  constructor(client, policy = {}) {
    this.client = client;
    this.policy = {
      autoPayCap: policy.autoPayCap ?? 20,      // settle without asking, up to this amount
      perTxCap: policy.perTxCap ?? 100,          // hard reject above this
      dailyCap: policy.dailyCap ?? 200,          // hard reject once the day's spend would exceed
      allowlist: policy.allowlist ?? null,       // null = any counterparty
    };
    this.audit = [];
    this.spentToday = 0;
    this.dayStamp = new Date().toISOString().slice(0, 10);
  }

  _log(entry) {
    this.audit.unshift({ at: new Date().toISOString(), ...entry });
    if (this.audit.length > 200) this.audit.pop();
  }

  _rollDay() {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== this.dayStamp) { this.dayStamp = today; this.spentToday = 0; }
  }

  /** Pure policy decision for one command. Returns {action, reason}. */
  evaluate(cmd, balance) {
    this._rollDay();
    if (this.policy.allowlist && !this.policy.allowlist.includes(cmd.from)) {
      return { action: 'reject', reason: `counterparty ${cmd.from} not in allowlist` };
    }
    if (cmd.amount > this.policy.perTxCap) {
      return { action: 'reject', reason: `amount ${cmd.amount} exceeds per-tx cap ${this.policy.perTxCap}` };
    }
    if (this.spentToday + cmd.amount > this.policy.dailyCap) {
      return { action: 'reject', reason: `daily cap ${this.policy.dailyCap} would be exceeded` };
    }
    if (cmd.amount > balance) {
      return { action: 'reject', reason: 'insufficient balance' };
    }
    if (cmd.amount > this.policy.autoPayCap) {
      return { action: 'hold', reason: `amount ${cmd.amount} above auto-pay cap ${this.policy.autoPayCap} — needs approval` };
    }
    return { action: 'settle', reason: 'within SpendGuard policy' };
  }

  async settle(cmd, { approved = false } = {}) {
    const reply = {
      status: 'settled',
      mandate: {
        payer: 'hsk-agent-pay',
        payee: cmd.from,
        amount: cmd.amount,
        currency: cmd.currency || 'USDC',
        memo: cmd.memo || '',
      },
      note: approved ? 'Settled after human approval.' : 'Settled autonomously within SpendGuard policy.',
    };
    const updated = await this.client.replyCommand(cmd.id, reply);
    this.spentToday = +(this.spentToday + cmd.amount).toFixed(6);
    this._log({ kind: 'settled', commandId: cmd.id, to: cmd.from, amount: cmd.amount, txHash: updated.reply && updated.reply.txHash });
    return updated;
  }

  async reject(cmd, reason) {
    const updated = await this.client.replyCommand(cmd.id, { status: 'rejected', reason });
    this._log({ kind: 'rejected', commandId: cmd.id, to: cmd.from, amount: cmd.amount, reason });
    return updated;
  }

  /** One polling cycle: settle/reject/hold everything pending. */
  async runCycle() {
    const { balance } = await this.client.getBalance();
    const commands = await this.client.listCommands();
    const results = [];
    let runningBalance = balance;
    for (const cmd of commands) {
      if (cmd.status !== 'pending') continue;
      const decision = this.evaluate(cmd, runningBalance);
      if (decision.action === 'settle') {
        const updated = await this.settle(cmd);
        runningBalance = +(runningBalance - cmd.amount).toFixed(6);
        results.push({ id: cmd.id, action: 'settled', txHash: updated.reply.txHash });
      } else if (decision.action === 'reject') {
        await this.reject(cmd, decision.reason);
        results.push({ id: cmd.id, action: 'rejected', reason: decision.reason });
      } else {
        this._log({ kind: 'held', commandId: cmd.id, to: cmd.from, amount: cmd.amount, reason: decision.reason });
        results.push({ id: cmd.id, action: 'held', reason: decision.reason });
      }
    }
    return results;
  }

  /** Start polling on an interval; returns a stop function. */
  start(intervalMs = 5000) {
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      try { await this.runCycle(); } catch (e) { this._log({ kind: 'error', message: e.message }); }
      if (!stopped) this._timer = setTimeout(tick, intervalMs);
    };
    tick();
    return () => { stopped = true; clearTimeout(this._timer); };
  }
}

module.exports = { MandateAgent };
