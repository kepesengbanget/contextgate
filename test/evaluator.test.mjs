import test from "node:test";
import assert from "node:assert/strict";
import { evaluateRule } from "../src/evaluator.mjs";

const now = Date.parse("2026-12-08T03:00:00Z");
const rule = {
  side: "sell",
  amount: 100,
  condition: "above",
  triggerPriceUsd: 0.19,
  minReserveUsd: 100_000,
  maxOrderReservePct: 1,
  maxPriceImpactPct: 1,
  maxQuoteDeviationPct: 2,
  maxVolatility1hPct: 8,
  minVolume24hUsd: 10_000,
  maxVolumeReserveRatio: 10,
  maxDataAgeSeconds: 900,
  maxTop10HolderPct: 80,
  minGtScore: 50,
};
const market = {
  priceUsd: 0.2,
  reserveUsd: 1_000_000,
  volume24hUsd: 500_000,
  volatility1hPct: 2,
  latestTradeAt: "2026-12-08T02:59:00Z",
  top10HolderPct: 60,
  gtScore: 90,
  mintAuthority: "no",
  freezeAuthority: "no",
  isHoneypot: "unknown",
};
const quote = { priceImpactPct: "0.01", swapUsdValue: "19.95" };

test("READY when trigger and market context pass", () => {
  assert.equal(evaluateRule(rule, market, quote, now).status, "READY");
});

test("WAIT when trigger has not fired", () => {
  assert.equal(evaluateRule({ ...rule, triggerPriceUsd: 0.3 }, market, quote, now).status, "WAIT");
});

test("BLOCKED when liquidity disappears after trigger", () => {
  const result = evaluateRule(rule, { ...market, reserveUsd: 1_000 }, quote, now);
  assert.equal(result.status, "BLOCKED");
  assert.ok(result.blockers.includes("liquidity"));
});

test("missing quote fails closed", () => {
  const result = evaluateRule(rule, market, null, now);
  assert.equal(result.status, "BLOCKED");
  assert.ok(result.blockers.includes("price-impact"));
});

import { isAllowedAlertWebhook, statusChanged } from "../src/server.mjs";

test("alert webhooks are allowlisted", () => {
  assert.equal(isAllowedAlertWebhook("https://discord.com/api/webhooks/1/abc"), true);
  assert.equal(isAllowedAlertWebhook("https://example.com/hook"), false);
  assert.equal(isAllowedAlertWebhook("http://discord.com/api/webhooks/1/abc"), false);
});

test("agent transitions are detected", () => {
  assert.equal(statusChanged("WAIT", "READY"), true);
  assert.equal(statusChanged("READY", "READY"), false);
});

import { sendAlert } from "../src/server.mjs";

test("alert delivery posts the expected webhook payload", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url: String(url), options };
    return { ok: true };
  };
  try {
    const delivered = await sendAlert(
      { name: "JUP rule", alertWebhookUrl: "https://discord.com/api/webhooks/1/abc" },
      {
        evaluation: { status: "READY", blockers: [] },
        token: { symbol: "JUP" },
        market: { priceUsd: 0.2 },
      },
    );
    assert.equal(delivered, true);
    assert.match(captured.url, /^https:\/\/discord\.com\//);
    assert.match(JSON.parse(captured.options.body).content, /ContextGate READY/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("ntfy alert uses a plain-text webhook payload", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url: String(url), options };
    return { ok: true };
  };
  try {
    const delivered = await sendAlert(
      { name: "JUP rule", alertWebhookUrl: "https://ntfy.sh/contextgate-test-topic" },
      {
        evaluation: { status: "READY", blockers: [] },
        token: { symbol: "JUP" },
        market: { priceUsd: 0.2 },
      },
    );
    assert.equal(delivered, true);
    assert.equal(captured.options.headers["content-type"], "text/plain");
    assert.match(captured.options.body, /ContextGate READY/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
