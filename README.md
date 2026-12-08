# ContextGate

**A price trigger is not enough. ContextGate auto-triggers only when the market can absorb the order safely.**

ContextGate is a rule-based, market-aware execution helper for Solana. A user defines a buy or sell rule with a USD price trigger and explicit market-context guardrails. The agent continuously evaluates the rule against CoinGecko onchain data and a live Jupiter quote. It returns one of four deterministic states:

- **WAIT** — the price trigger has not fired.
- **READY** — the price trigger fired and every hard guardrail passed.
- **BLOCKED** — the price trigger fired, but at least one market-context guardrail failed.
- **EXPIRED** — the rule passed its expiry time.

When a rule becomes READY, ContextGate re-checks the full rule and can prepare an **unsigned** Jupiter swap transaction for the user's wallet to review and sign. ContextGate never takes custody, stores private keys, signs, or broadcasts transactions.

**Live demo:** <https://contextgate-green.vercel.app>

ContextGate was built during the Superteam **Long Tail: AI Agents with CoinGecko Data** hackathon.

![ContextGate READY decision](screenshots/contextgate-ready.png)

## Problem

Conventional limit and trigger orders usually ask only one question: *did price cross the target?* That is not enough on Solana's long-tail markets. By the time a trigger fires, liquidity may have been pulled, the executable quote may have drifted away from the displayed price, volatility may be extreme, volume may look manufactured, holder concentration may be dangerous, or the underlying market data may be stale.

ContextGate treats execution as a context decision, not just a price decision.

## How it works

1. The user enters a Solana token mint, side, amount, trigger direction, and trigger price.
2. The user sets guardrails for liquidity, order size, price impact, quote deviation, volatility, volume, data freshness, holder concentration, GT Score, and token authorities.
3. The server fetches CoinGecko onchain market context and selects the token's deepest recently active Solana pool.
4. The server requests a live Jupiter quote for the exact order size and slippage limit.
5. A deterministic evaluator checks the trigger and every guardrail. Missing or unverifiable hard-guardrail data fails closed.
6. The UI can poll every 30 seconds and notify the user when the state becomes READY.
7. Persistent Agent Mode saves rules in private Vercel Blob storage. A Vercel Schedule checks them every 15 minutes after the browser closes, records decision transitions, and can alert a Discord, Slack, or Telegram webhook on READY or BLOCKED.
8. On READY, the prepare endpoint evaluates the rule again before asking Jupiter to build an unsigned transaction. If the market moved in the meantime, no transaction is prepared. Phantom or Solflare can then review, sign, and send it from the user wallet.

## Guardrails

The current evaluator checks:

- Price trigger direction and level
- Best-pool reserve in USD
- Order size as a percentage of pool reserve
- Jupiter quoted price impact
- Jupiter quote value deviation from CoinGecko-valued order size
- One-hour OHLCV high-low range
- 24-hour pool volume
- Volume-to-reserve sanity ratio
- Latest pool trade freshness
- Top-10 holder concentration
- CoinGecko GT Score
- Mint authority and freeze authority
- Honeypot signal

Every check is shown in the UI with its actual value, configured limit, pass/fail state, and a plain-language explanation. There is no opaque risk score deciding execution.

## How CoinGecko API is used

CoinGecko data is the core market-context layer. ContextGate uses CoinGecko onchain endpoints for:

- Solana token identity, decimals, and USD price
- Token pools and the selected active pool's reserve, volume, transactions, and price change
- Pool OHLCV candles for one-hour volatility/range
- Recent pool trades for data-freshness checks
- Holder count and top-10 holder distribution
- GT Score and verification status
- Mint authority, freeze authority, and honeypot signals

Without an API key, the prototype uses the public GeckoTerminal API. If `COINGECKO_API_KEY` is configured, the same onchain endpoint shapes are called through CoinGecko's Demo or Pro/Analyst API host according to `COINGECKO_API_TIER`.

Data by CoinGecko API.

## How Solana is used

ContextGate is built specifically for Solana execution:

- Rules are keyed by Solana token mint address.
- Market context comes from Solana DEX pools.
- Jupiter provides the executable Solana swap quote for the exact mint pair, amount, and slippage bound.
- When every guardrail passes, Jupiter builds an unsigned Solana swap transaction for the user's public key.
- Phantom or Solflare wallet connection fills the public key and can sign/send the prepared transaction after explicit wallet approval.
- The user reviews and signs in their own wallet; ContextGate cannot move funds.

The default quote asset is Solana USDC (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`).

## Run locally

Requirements: Node.js 20 or newer. Install dependencies with `npm install`.

```bash
cp .env.example .env
npm install
npm test
npm start
```

Then open <http://localhost:4173>.

The `.env` file is optional for the public-data prototype. To use a CoinGecko API key, set:

```bash
COINGECKO_API_KEY=your_key_here
COINGECKO_API_TIER=demo
PORT=4173
```

Use `COINGECKO_API_TIER=pro` or `analyst` for a Pro/Analyst key. Never commit a real key.

The server loads `.env` for local development without overriding variables already set by the deployment environment.

## Demo scenarios

The UI includes three one-click scenarios using live JUP market data:

1. **READY demo** — trigger below the current price with normal guardrails.
2. **WAIT demo** — trigger far above the current price.
3. **BLOCKED demo** — trigger already met, but the minimum pool reserve is intentionally impossible, proving that a fired price trigger does not override market context.

Live prototype checks on 2026-12-08 returned READY, WAIT, and BLOCKED as expected. At that check, JUP was about $0.2016 and the deepest pool reserve was about $1.38 million. These values are time-sensitive and will change.

![ContextGate WAIT decision](screenshots/contextgate-wait.png)

![ContextGate BLOCKED decision](screenshots/contextgate-blocked.png)

## API

### `POST /api/evaluate`

Evaluates a rule and returns the token, market context, selected pool, Jupiter quote, and deterministic decision with every check.

### `POST /api/prepare-swap`

Accepts `{ rule, userPublicKey }`, re-evaluates the rule, and only if the fresh decision is READY asks Jupiter to build an unsigned swap transaction. The response includes the base64 unsigned transaction and last valid block height.

### Agent Mode API

- `POST /api/agent/rules` saves a persistent rule for the browser-generated owner token.
- `GET /api/agent/rules` lists that owner's rules and decision log.
- `DELETE /api/agent/rules?id=...` deletes an owned rule.
- `POST /api/agent/run` immediately checks that owner's saved rules.
- `POST /api/agent/monitor` is the scheduled server monitor; it is rate-limited and skips duplicate runs inside 10 minutes.

Alert webhook destinations are allowlisted to Discord, Slack, Telegram, and ntfy HTTPS hosts to avoid turning the monitor into an arbitrary server-side request tool.

### `GET /api/health`

Returns service health and version.

## Project structure

```text
public/              Browser UI
src/evaluator.mjs    Deterministic rule and guardrail evaluator
src/server.mjs       CoinGecko/Jupiter integration and HTTP API
test/                Evaluator tests
```

## Safety model and limitations

- **Fail closed:** missing liquidity, quote, OHLCV, freshness, holder, or GT Score data blocks READY.
- **No custody:** the app accepts only a wallet public key for unsigned transaction construction.
- **Fresh re-check:** preparing a transaction re-evaluates the rule instead of trusting an earlier READY state.
- **Bounded slippage:** the Jupiter quote uses the user's slippage limit, capped at 1000 bps in this prototype.
- **Decision receipt:** the UI can download a JSON receipt containing the rule, market snapshot, selected pool, quote, every guardrail result, source, and evaluation time.
- **Public-demo hardening:** API request bodies are size-limited, evaluate/prepare endpoints are rate-limited per client, static-file paths are constrained to `public/`, and responses include CSP and other browser security headers.
- **Not financial advice:** guardrails reduce specific execution risks; they do not make a trade safe or profitable.
- **Prototype scope:** Persistent Agent Mode uses a browser-held owner token rather than accounts. Anyone with that token can manage its rules, so it should be treated like a password. There is no autonomous signing.
- **Data limits:** public CoinGecko/GeckoTerminal access is rate-limited. The server caches market data for 60 seconds and quotes for 15 seconds to reduce repeated calls.
- **Pool selection:** the prototype evaluates the deepest returned Solana pool that traded in the last 15 minutes, falling back to the deepest pool. A production version should aggregate context across pools and compare it with the actual Jupiter route.

## Project workflow

See [`PROJECT_FLOWCHART.md`](PROJECT_FLOWCHART.md) for the editable Mermaid flowchart and [`screenshots/contextgate-project-flowchart.png`](screenshots/contextgate-project-flowchart.png) for the rendered version. It tracks completed work, approval gates, QA loop, demo assets, and submission deadlines.

## Roadmap

- Account-based rule ownership and encrypted alert destinations
- More frequent monitoring on a paid scheduler tier
- Route-aware liquidity analysis across all pools used by Jupiter
- Historical replay/backtesting of guardrail decisions
- Natural-language rule creation with a deterministic confirmation step
- Decision receipts that bind the rule, market snapshot, quote, and final transaction signature
