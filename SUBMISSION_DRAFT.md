# ContextGate — Submission Draft

## One-liner

ContextGate is a market-context execution guardrail for Solana: a price trigger can auto-trigger only when CoinGecko market context and a live Jupiter quote prove the market can absorb the order safely.

## Problem

Price-only trigger orders can fire at exactly the wrong moment. On Solana's long-tail markets, liquidity may have been pulled, the executable quote may differ from the displayed price, volatility may be extreme, volume may be manufactured, holder concentration may be dangerous, or market data may be stale. A target price alone does not prove that execution is safe.

## Solution

The user creates a buy or sell rule with a USD price trigger and explicit guardrails. ContextGate continuously evaluates:

- Pool reserve and order size relative to liquidity
- Jupiter price impact
- Quote deviation from CoinGecko-valued order size
- One-hour OHLCV range
- 24-hour volume and volume-to-reserve sanity
- Latest-trade freshness
- Top-10 holder concentration
- GT Score
- Mint/freeze authority and honeypot signals

The deterministic agent returns **WAIT**, **READY**, **BLOCKED**, or **EXPIRED**, with every actual value, limit, and reason shown. Missing hard-guardrail data fails closed. Persistent Agent Mode saves rules server-side, checks them every 15 minutes after the browser closes, records decision transitions, and alerts Discord/Slack/Telegram/ntfy webhooks on READY or BLOCKED. When READY, ContextGate re-checks the rule and prepares an unsigned Jupiter transaction for Phantom/Solflare wallet review and signing. It never takes custody or signs for the user.

## How CoinGecko API is used

CoinGecko is the core market-context layer: Solana token price and decimals, DEX pools, reserve, volume, OHLCV, recent trades, holder distribution, GT Score, mint/freeze authority, and honeypot signals. These data drive the guardrail decision rather than merely decorating the UI.

Data by CoinGecko API.

## How Solana is used

Rules are keyed by Solana mint. Market context comes from Solana DEX pools. Jupiter supplies the executable Solana swap quote and, after a fresh READY re-check, builds the unsigned Solana transaction for the user's public key.

## Demo story

1. Create a JUP sell rule.
2. Show **WAIT** when the trigger has not fired.
3. Show **BLOCKED** when the trigger fires but liquidity context fails.
4. Show **READY** when price, CoinGecko context, and Jupiter quote all pass.
5. Save the rule to persistent Agent Mode, show the decision log, download the receipt, connect Phantom/Solflare, and prepare the unsigned transaction without giving ContextGate custody.

## Links to fill before submission

- Live demo: https://contextgate-green.vercel.app
- Public GitHub repo: https://github.com/kepesengbanget/contextgate
- Demo video: https://youtu.be/lUSO9MiWK5w (2:24, public on YouTube channel auliasaffa @auliasaffa8991, published 2026-12-09)
