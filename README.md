# HSK AgentPay

**An autonomous payment agent for agent-to-agent (A2A) settlement on HashKey Chain, built on the HSP API.**

Built for **HSK Chain Horizon · Track 2: Agent Payments & A2A Settlement** (HashKey Chain / HashFans HSP).

## The problem

AI agents are starting to buy services from each other — data, inference, storage, labelling —
but an agent that can *pay* is an agent that can be drained. Handing an LLM a wallet key with no
guardrails is how treasuries disappear: one prompt-injected invoice and the balance is gone.
Agent-to-agent commerce needs a payment layer where **autonomy is bounded by policy** and every
payment leaves **verifiable evidence**.

## What AgentPay does

AgentPay is a payment agent that receives **payment mandates** from other agents through the
HSP API and settles them under a strict **SpendGuard** policy:

1. **Intent** — counterparty agents send payment requests; AgentPay polls `GET /commands`.
2. **Policy** — every mandate is checked against SpendGuard:
   - per-transaction cap (hard reject above),
   - daily cumulative cap (hard reject above),
   - auto-pay threshold (above it, the mandate is **held for human approval**),
   - optional counterparty allowlist and a balance check.
3. **Settlement** — in-policy mandates are paid from the agent's HSP wallet and answered with a
   settlement receipt via `POST /commands/{id}/reply`; out-of-policy mandates are rejected with a
   machine-readable reason the requesting agent can act on.
4. **Verification** — every receipt carries the settlement transaction hash, so the payee can
   independently verify the payment instead of trusting the agent's word — mirroring HSP's
   *Intent → Settlement → Verification* model from the HashFans developer guide.

A live dashboard shows the wallet, the policy, the mandate inbox, and the full decision log —
including *why* each mandate was settled, held, or rejected.

## Architecture

```
counterparty agents ──payment mandates──▶ HSP API (api.hashfans.io)
                                                │  ▲
                          GET /commands ────────┘  └──── POST /commands/{id}/reply (receipt)
                                                │
                                         ┌──────┴───────┐
                                         │ MandateAgent │  policy engine (SpendGuard)
                                         └──────┬───────┘
                          wallet ops ───────────┤  GET /users/profile/balance
                                                │  POST /users/profile/wallet[/deposit|/withdraw]
                                         ┌──────┴───────┐
                                         │  Dashboard   │  wallet · policy · inbox · audit log
                                         └──────────────┘
```

| File | Role |
| --- | --- |
| `src/hspClient.js` | Real HSP API client — HMAC-SHA256 request signing exactly as documented (`apikey`, `X-Nonce`, `X-Timestamp`, `X-Signature` over `/{endpoint}\n{nonce}\n{timestamp}`) |
| `src/mockHsp.js` | Faithful in-memory sandbox of the same API — the whole system runs offline with no credentials |
| `src/agent.js` | `MandateAgent` — polling loop + SpendGuard policy evaluation + settle/reject/hold decisions with an audit log |
| `src/server.js` | Zero-dependency Node server: dashboard + JSON API |
| `public/index.html` | Dashboard (also runs standalone — e.g. on GitHub Pages — with a built-in browser sandbox engine) |
| `test/smoke.js` | Known-answer signing test + end-to-end sandbox settlement flow |

**Zero npm dependencies.** Node ≥ 18 is all you need.

## Run it

```bash
# Sandbox mode (no keys needed) — full demo with mocked HSP API
npm start            # dashboard on http://localhost:4173
npm test             # signing known-answer + end-to-end settlement tests

# Live mode — get a key pair at https://hashfans.io → API Key Management, then:
cp .env.example .env # fill HSP_API_KEY / HSP_API_SECRET
HSP_API_KEY=... HSP_API_SECRET=... npm start
```

Policy is configurable via env: `AGENT_AUTO_PAY_CAP` (default 20 USDC),
`AGENT_PER_TX_CAP` (default 100), `AGENT_DAILY_CAP` (default 200).

## Why this fits Track 2

- Uses the **HSP API** as the settlement rail, exactly the surface the track specifies.
- Implements the track's core loop — *take the receiving agent's payment terms → create a
  mandate decision → settle through the wallet → return verifiable evidence*.
- Adds the missing safety layer for real A2A commerce: **bounded autonomy**. The agent is
  genuinely autonomous inside its policy and physically cannot overspend it.
- Testnet-first and zero-custody of user funds: the agent operates its own HSP wallet
  (HSK testnet, chainId 197) with sandbox funds until an organizer API key is configured.

## Status / honesty note

The HSP API key pair is issued per account at hashfans.io (API Key Management, account-holder
login). Until that key is configured, AgentPay runs in its sandbox mode, which implements the
complete documented API surface and signing scheme — switching to live mode is a two-variable
env change, no code changes. The signing implementation is covered by a known-answer test in
`test/smoke.js`.
