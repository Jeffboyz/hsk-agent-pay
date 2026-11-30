# Demo video script — HSK AgentPay (target ≤ 2:30)

Shot-by-shot plan for recording the dashboard demo (sandbox mode, no keys needed).
Record the browser at http://localhost:4173 (`npm start`) or the GitHub Pages copy.

| # | Shot | On screen | Narration |
|---|------|-----------|-----------|
| 1 | 0:00–0:15 | Title + dashboard overview | "This is HSK AgentPay — an autonomous payment agent for agent-to-agent settlement on HashKey Chain, built on the HSP API. Track 2: Agent Payments & A2A Settlement." |
| 2 | 0:15–0:35 | Wallet card | "The agent holds its own HSP wallet. Balance, deposits and withdrawals all go through the documented HSP endpoints — every request signed with HMAC-SHA256." |
| 3 | 0:35–0:55 | SpendGuard card | "Autonomy is bounded by SpendGuard: a per-transaction cap, a daily cap, and an auto-pay threshold. The agent can never spend outside this policy." |
| 4 | 0:55–1:20 | Click **Run agent cycle** | "Two payment mandates are waiting — an invoice agent and an API metering agent. One click: the agent polls /commands, checks policy, and settles both. Receipts with transaction hashes are posted back via /commands/{id}/reply." |
| 5 | 1:20–1:45 | Simulate incoming mandate: amount 60 | "Now a 60 USDC mandate — above the auto-pay threshold. The agent holds it for human approval instead of paying. I approve it here, and only then does it settle." |
| 6 | 1:45–2:05 | Simulate incoming mandate: amount 500 | "A 500 USDC mandate breaks the per-transaction cap — rejected automatically, with a machine-readable reason the requesting agent can act on." |
| 7 | 2:05–2:30 | Decision log + closing | "Every decision is in the audit log with its reason and tx hash — verifiable evidence, not trust-me flags. AgentPay: bounded autonomy for agent-to-agent commerce on HashKey Chain." |
