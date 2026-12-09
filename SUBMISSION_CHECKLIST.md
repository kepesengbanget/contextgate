# ContextGate — Superteam / CoinGecko submission checklist

Track: **Long Tail: AI Agents with CoinGecko Data**

Important dates recorded on 2026-12-08:

- Complimentary CoinGecko Analyst API access claim deadline: **2026-12-12 23:59 UTC**
- Submission deadline: **2026-12-15 23:59 UTC** (**2026-12-16 06:59 WIB**)
- Winners announced: **2026-12-22**

Re-check the live listing before submitting; dates and requirements may change.

## Built and verified

- [x] Working local web prototype
- [x] CoinGecko/GeckoTerminal Solana token, pool, OHLCV, trades, holder, GT Score, and authority data
- [x] Jupiter live quote integration
- [x] Deterministic WAIT / READY / BLOCKED / EXPIRED evaluator
- [x] Fail-closed hard guardrails
- [x] Auto-check every 30 seconds in the browser
- [x] READY notification support in the browser
- [x] Unsigned Jupiter transaction preparation after a fresh READY re-check
- [x] Unit tests for READY, WAIT, BLOCKED, and missing-quote fail-closed behavior
- [x] GitHub Actions CI (Node 20, `npm ci` + `npm test` on push/PR) pushed to public repo 2026-12-08 and passing
- [x] Live READY, WAIT, and BLOCKED scenario checks
- [x] README with setup, CoinGecko usage, Solana usage, safety model, and limitations
- [x] `.env.example` without real keys
- [x] CoinGecko attribution in UI and README
- [x] READY, WAIT, and BLOCKED screenshots in `screenshots/`
- [x] Project flowchart PNG and editable Mermaid source (`PROJECT_FLOWCHART.md`)
- [x] Product finalization pass: active-pool selection, rule expiry UI, decision receipt download, XSS escaping, security headers, body-size limit, per-client API rate limits, `.env` loading
- [x] Mobile READY screenshot
- [x] Persistent Agent Mode: private Blob rule storage, 15-minute server schedule, decision log, Discord/Slack/Telegram/ntfy alert webhooks
- [x] Phantom/Solflare connect and wallet sign/send flow for prepared unsigned transactions
- [x] Submission draft (`SUBMISSION_DRAFT.md`)
- [x] Render deployment config (`render.yaml`) and `Procfile` (Render blocked: card required even for Free)
- [x] Vercel serverless adaptation (`api/*.mjs`, `vercel.json`)
- [x] GitHub account checked: `kepesengbanget`; `kepesengbanget/contextgate` did not exist at check time

## Needs user approval / account action

- [x] Decide to enter the Superteam track with ContextGate (user: “lanjut”, 2026-12-08)
- [x] Claim complimentary CoinGecko Analyst API access submitted 2026-12-08 to auliasaffa8991@gmail.com; confirmation: registered for Solana hackathon API access, access details to be emailed, complimentary Analyst access ends 2026-12-31; no reference number shown
- [x] Public GitHub repository created: https://github.com/kepesengbanget/contextgate
- [x] Code published publicly with user approval
- [x] Public demo hosting route chosen: Vercel
- [x] Public deployment approved; Vercel selected after Render required a card
- [x] Final entry submitted manually by user on Superteam web form 2026-12-09

## Submission assets still needed

- [x] Public GitHub repo link: https://github.com/kepesengbanget/contextgate
- [x] Live demo/app link: https://contextgate-green.vercel.app
- [x] CoinGecko Analyst API key configured in Vercel Production and verified live (source: CoinGecko API)
- [x] Demo video published publicly on YouTube (2:24, maximum 3 minutes): https://youtu.be/lUSO9MiWK5w (channel auliasaffa @auliasaffa8991, 2026-12-09)
- [ ] Optional fourth screenshot/GIF showing unsigned-transaction preparation
- [x] Final README pass with live demo and repo links
- [x] Local secret scan: no real API keys, wallet secrets, seed phrases, or private keys found
- [x] Re-confirmed no secrets are present in the public repository; CoinGecko key exists only in Vercel Production env
- [x] README states ContextGate was built during the hackathon
- [x] CoinGecko attribution is visible in the demo and README
- [x] Final submission text draft: problem, solution, CoinGecko usage, Solana usage, safety model

## Suggested 3-minute demo flow

1. **0:00–0:25 — Problem:** price-only triggers can fire into drained liquidity, stale data, or a bad executable quote.
2. **0:25–0:55 — Rule:** create a JUP sell rule and explain the market-context guardrails.
3. **0:55–1:25 — WAIT:** show a trigger that has not fired.
4. **1:25–1:55 — BLOCKED:** show the trigger met but liquidity guardrail blocking execution.
5. **1:55–2:35 — READY:** show every CoinGecko and Jupiter check passing with actual values and limits.
6. **2:35–3:00 — Auto-trigger output:** prepare the unsigned Jupiter transaction and emphasize no custody, no signing, no broadcast by ContextGate.
