import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { evaluateRule } from "./evaluator.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

// Load a local .env for development without overriding real deployment env vars.
const envPath = join(root, ".env");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]] !== undefined) continue;
    process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || "0.0.0.0";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const marketCache = new Map();
const quoteCache = new Map();
const requestBuckets = new Map();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function rateLimit(request, bucket, limit, windowMs = 60_000) {
  const forwarded = String(request.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const client = forwarded || request.socket.remoteAddress || "unknown";
  const key = `${bucket}:${client}`;
  const now = Date.now();
  const hits = (requestBuckets.get(key) || []).filter((at) => now - at < windowMs);
  if (hits.length >= limit) throw new HttpError(429, "Too many requests. Wait a minute and try again.");
  hits.push(now);
  requestBuckets.set(key, hits);
}

function coinGeckoBase() {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) return { base: "https://api.geckoterminal.com/api/v2", headers: {} };
  const tier = (process.env.COINGECKO_API_TIER || "demo").toLowerCase();
  if (tier === "pro" || tier === "analyst") {
    return {
      base: "https://pro-api.coingecko.com/api/v3/onchain",
      headers: { "x-cg-pro-api-key": key },
    };
  }
  return {
    base: "https://api.coingecko.com/api/v3/onchain",
    headers: { "x-cg-demo-api-key": key },
  };
}

async function getJson(url, headers = {}) {
  const response = await fetch(url, {
    headers: { accept: "application/json", ...headers },
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body?.status?.error_message || body?.error || `HTTP ${response.status}`;
    throw new HttpError(response.status === 429 ? 429 : 502, `${new URL(url).hostname}: ${message}`);
  }
  return body;
}

function decimalToAtomic(value, decimals) {
  const text = String(value).trim();
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error("Amount must be a positive decimal number.");
  const [whole, fraction = ""] = text.split(".");
  if (fraction.length > decimals) throw new Error(`Amount supports at most ${decimals} decimal places.`);
  return (BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0")).toString();
}

function normalizeRule(input = {}) {
  const rule = {
    mint: String(input.mint || "").trim(),
    side: input.side === "buy" ? "buy" : "sell",
    amount: Number(input.amount),
    condition: input.condition === "below" ? "below" : "above",
    triggerPriceUsd: Number(input.triggerPriceUsd),
    maxSlippageBps: Number(input.maxSlippageBps ?? 100),
    minReserveUsd: Number(input.minReserveUsd ?? 100_000),
    maxOrderReservePct: Number(input.maxOrderReservePct ?? 1),
    maxPriceImpactPct: Number(input.maxPriceImpactPct ?? 1),
    maxQuoteDeviationPct: Number(input.maxQuoteDeviationPct ?? 2),
    maxVolatility1hPct: Number(input.maxVolatility1hPct ?? 8),
    minVolume24hUsd: Number(input.minVolume24hUsd ?? 10_000),
    maxVolumeReserveRatio: Number(input.maxVolumeReserveRatio ?? 10),
    maxDataAgeSeconds: Number(input.maxDataAgeSeconds ?? 900),
    maxTop10HolderPct: Number(input.maxTop10HolderPct ?? 80),
    minGtScore: Number(input.minGtScore ?? 50),
    expiresAt: input.expiresAt || null,
  };
  if (!BASE58.test(rule.mint)) throw new Error("Enter a valid Solana token mint address.");
  for (const [key, value] of Object.entries(rule)) {
    if (typeof value === "number" && (!Number.isFinite(value) || value < 0)) {
      throw new Error(`${key} must be a non-negative number.`);
    }
  }
  if (rule.amount <= 0 || rule.triggerPriceUsd <= 0) throw new Error("Amount and trigger price must be above zero.");
  if (rule.maxSlippageBps > 1000) throw new Error("Slippage guardrail cannot exceed 1000 bps in this prototype.");
  if (rule.maxOrderReservePct > 100 || rule.maxTop10HolderPct > 100 || rule.minGtScore > 100) {
    throw new Error("Percentage and GT Score guardrails cannot exceed 100.");
  }
  if (rule.expiresAt && Number.isNaN(Date.parse(rule.expiresAt))) {
    throw new Error("Expiry must be a valid date and time.");
  }
  return rule;
}

async function fetchMarket(mint) {
  const cached = marketCache.get(mint);
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  const { base, headers } = coinGeckoBase();
  const [tokenBody, infoBody, poolsBody] = await Promise.all([
    getJson(`${base}/networks/solana/tokens/${mint}`, headers),
    getJson(`${base}/networks/solana/tokens/${mint}/info`, headers),
    getJson(`${base}/networks/solana/tokens/${mint}/pools?page=1`, headers),
  ]);
  const token = tokenBody.data?.attributes;
  const info = infoBody.data?.attributes;
  const pools = (poolsBody.data || [])
    .filter((pool) => Number(pool.attributes?.reserve_in_usd) > 0)
    .sort((a, b) => Number(b.attributes.reserve_in_usd) - Number(a.attributes.reserve_in_usd));
  // Prefer the deepest pool that actually traded in the last 15 minutes. A
  // large but dormant pool can otherwise make freshness block every rule.
  const pool = pools.find((candidate) => {
    const m15 = candidate.attributes?.transactions?.m15;
    return Number(candidate.attributes?.volume_usd?.m15) > 0 || Number(m15?.buys) + Number(m15?.sells) > 0;
  }) || pools[0];
  if (!token || !pool) throw new Error("CoinGecko returned no priced Solana pool for this mint.");

  const poolAddress = pool.attributes.address;
  const baseId = pool.relationships?.base_token?.data?.id || "";
  const tokenSide = baseId.endsWith(mint) ? "base" : "quote";
  const [ohlcvBody, tradesBody] = await Promise.all([
    getJson(`${base}/networks/solana/pools/${poolAddress}/ohlcv/minute?aggregate=5&limit=24&token=${tokenSide}`, headers),
    getJson(`${base}/networks/solana/pools/${poolAddress}/trades`, headers),
  ]);
  const candles = ohlcvBody.data?.attributes?.ohlcv_list || [];
  const recent = candles.slice(0, 12);
  let volatility1hPct = null;
  if (recent.length) {
    const high = Math.max(...recent.map((candle) => Number(candle[2])));
    const low = Math.min(...recent.map((candle) => Number(candle[3])));
    const close = Number(recent[0][4]);
    if (close > 0) volatility1hPct = (high - low) / close * 100;
  }
  const latestTradeAt = tradesBody.data?.[0]?.attributes?.block_timestamp || null;

  const value = {
    token: {
      mint,
      name: token.name,
      symbol: token.symbol,
      decimals: Number(token.decimals),
      imageUrl: token.image_url,
      coingeckoCoinId: token.coingecko_coin_id,
    },
    market: {
      priceUsd: Number(token.price_usd),
      reserveUsd: Number(pool.attributes.reserve_in_usd),
      volume24hUsd: Number(pool.attributes.volume_usd?.h24),
      volatility1hPct,
      latestTradeAt,
      top10HolderPct: Number(info?.holders?.distribution_percentage?.top_10),
      holderCount: info?.holders?.count ?? null,
      gtScore: Number(info?.gt_score),
      gtVerified: Boolean(info?.gt_verified),
      mintAuthority: info?.mint_authority ?? "unknown",
      freezeAuthority: info?.freeze_authority ?? "unknown",
      isHoneypot: info?.is_honeypot ?? "unknown",
    },
    pool: {
      address: poolAddress,
      name: pool.attributes.name,
      dex: pool.relationships?.dex?.data?.id || "unknown",
      createdAt: pool.attributes.pool_created_at,
      priceChange24hPct: Number(pool.attributes.price_change_percentage?.h24),
      transactions24h: pool.attributes.transactions?.h24 || null,
    },
    source: process.env.COINGECKO_API_KEY ? "CoinGecko API" : "CoinGecko via GeckoTerminal public API",
  };
  marketCache.set(mint, { at: Date.now(), value });
  return value;
}

async function fetchQuote(rule, token) {
  const inputMint = rule.side === "buy" ? USDC : rule.mint;
  const outputMint = rule.side === "buy" ? rule.mint : USDC;
  const decimals = rule.side === "buy" ? 6 : token.decimals;
  const amount = decimalToAtomic(rule.amount, decimals);
  const params = new URLSearchParams({
    inputMint,
    outputMint,
    amount,
    slippageBps: String(Math.round(rule.maxSlippageBps)),
  });
  const key = params.toString();
  const cached = quoteCache.get(key);
  if (cached && Date.now() - cached.at < 15_000) return cached.value;
  const value = await getJson(`https://lite-api.jup.ag/swap/v1/quote?${params}`);
  quoteCache.set(key, { at: Date.now(), value });
  return value;
}

async function evaluate(input) {
  const rule = normalizeRule(input);
  const { token, market, pool, source } = await fetchMarket(rule.mint);
  let quote = null;
  let quoteError = null;
  try {
    quote = await fetchQuote(rule, token);
  } catch (error) {
    quoteError = error.message;
  }
  const evaluation = evaluateRule(rule, market, quote);
  return { rule, token, market, pool, quote, quoteError, evaluation, source, attribution: "Data by CoinGecko API" };
}

async function prepareSwap(input) {
  const userPublicKey = String(input.userPublicKey || "").trim();
  if (!BASE58.test(userPublicKey)) throw new Error("Enter the wallet public key that will review and sign.");
  const result = await evaluate(input.rule);
  if (result.evaluation.status !== "READY") {
    return { prepared: false, ...result };
  }
  const response = await fetch("https://lite-api.jup.ag/swap/v1/swap", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      quoteResponse: result.quote,
      userPublicKey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.swapTransaction) {
    throw new HttpError(response.status === 429 ? 429 : 502, body?.error || `Jupiter swap build failed with HTTP ${response.status}.`);
  }
  return {
    prepared: true,
    unsignedTransactionBase64: body.swapTransaction,
    lastValidBlockHeight: body.lastValidBlockHeight,
    warning: "Unsigned transaction only. Review it in your wallet before signing; ContextGate never signs or broadcasts.",
    ...result,
  };
}


const AGENT_STATE_PATH = "contextgate/agent-state.json";
const ALERT_HOSTS = new Set(["discord.com", "discordapp.com", "hooks.slack.com", "api.telegram.org", "ntfy.sh"]);
let memoryAgentState = { rules: [], lastMonitorAt: null };

export function isAllowedAlertWebhook(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ALERT_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

export function statusChanged(previous, next) {
  return Boolean(previous && next && previous !== next);
}

function ownerHash(request) {
  const token = String(request.headers["x-agent-owner-token"] || "");
  if (token.length < 32 || token.length > 256) throw new HttpError(401, "Agent owner token is required.");
  return createHash("sha256").update(token).digest("hex");
}

function sameHash(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && timingSafeEqual(left, right);
}

async function loadAgentState() {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) {
    return structuredClone(memoryAgentState);
  }
  const { get } = await import("@vercel/blob");
  const result = await get(AGENT_STATE_PATH, { access: "private", useCache: false });
  if (!result || result.statusCode === 404 || !result.stream) return { rules: [], lastMonitorAt: null };
  const text = await new Response(result.stream).text();
  const state = JSON.parse(text || "{}");
  return { rules: Array.isArray(state.rules) ? state.rules : [], lastMonitorAt: state.lastMonitorAt || null };
}

async function saveAgentState(state) {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) {
    memoryAgentState = structuredClone(state);
    return;
  }
  const { put } = await import("@vercel/blob");
  await put(AGENT_STATE_PATH, JSON.stringify(state), {
    access: "private",
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 60,
  });
}

function publicRule(record) {
  const { ownerHash: _ownerHash, alertWebhookUrl, ...safe } = record;
  return { ...safe, alertConfigured: Boolean(alertWebhookUrl) };
}

async function createAgentRule(request, input) {
  const hash = ownerHash(request);
  const rule = normalizeRule(input.rule || input);
  const alertWebhookUrl = String(input.alertWebhookUrl || "").trim();
  if (!isAllowedAlertWebhook(alertWebhookUrl)) {
    throw new HttpError(400, "Alert webhook must be an HTTPS Discord, Slack, Telegram, or ntfy webhook URL.");
  }
  const walletPublicKey = String(input.walletPublicKey || "").trim();
  if (walletPublicKey && !BASE58.test(walletPublicKey)) throw new HttpError(400, "Wallet public key is invalid.");
  const state = await loadAgentState();
  const mine = state.rules.filter((record) => sameHash(record.ownerHash, hash) && record.active);
  if (mine.length >= 10) throw new HttpError(429, "Agent Mode allows up to 10 active rules per owner in this prototype.");
  if (state.rules.filter((record) => record.active).length >= 50) throw new HttpError(429, "Agent Mode capacity reached for this prototype.");
  const now = new Date().toISOString();
  const record = {
    id: randomUUID(),
    ownerHash: hash,
    name: String(input.name || "ContextGate rule").slice(0, 80),
    rule,
    walletPublicKey: walletPublicKey || null,
    alertWebhookUrl: alertWebhookUrl || null,
    active: true,
    createdAt: now,
    updatedAt: now,
    lastStatus: null,
    lastCheckedAt: null,
    lastPriceUsd: null,
    lastReserveUsd: null,
    lastBlockers: [],
    events: [{ at: now, type: "created", status: null, detail: "Rule saved to persistent Agent Mode." }],
  };
  state.rules.push(record);
  await saveAgentState(state);
  return publicRule(record);
}

async function listAgentRules(request) {
  const hash = ownerHash(request);
  const state = await loadAgentState();
  return {
    persistent: Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID),
    lastMonitorAt: state.lastMonitorAt,
    rules: state.rules.filter((record) => sameHash(record.ownerHash, hash)).map(publicRule),
  };
}

async function deleteAgentRule(request, id) {
  const hash = ownerHash(request);
  const state = await loadAgentState();
  const before = state.rules.length;
  state.rules = state.rules.filter((record) => !(record.id === id && sameHash(record.ownerHash, hash)));
  if (state.rules.length === before) throw new HttpError(404, "Agent rule not found.");
  await saveAgentState(state);
  return { deleted: true, id };
}

export async function sendAlert(record, result) {
  if (!record.alertWebhookUrl || !isAllowedAlertWebhook(record.alertWebhookUrl)) return false;
  const url = new URL(record.alertWebhookUrl);
  const message = `ContextGate ${result.evaluation.status}: ${record.name} — ${result.token.symbol} at $${result.market.priceUsd}. Blockers: ${result.evaluation.blockers.join(", ") || "none"}. Data by CoinGecko API.`;
  const isNtfy = url.hostname === "ntfy.sh";
  const body = url.hostname === "hooks.slack.com" ? { text: message }
    : url.hostname === "api.telegram.org" ? { text: message }
    : { content: message };
  const response = await fetch(url, {
    method: "POST",
    headers: isNtfy ? { "content-type": "text/plain", title: `ContextGate ${result.evaluation.status}` } : { "content-type": "application/json" },
    body: isNtfy ? message : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  return response.ok;
}

async function runAgent({ owner = null, scheduled = false } = {}) {
  const state = await loadAgentState();
  const now = Date.now();
  if (scheduled && state.lastMonitorAt && now - Date.parse(state.lastMonitorAt) < 10 * 60_000) {
    return { skipped: true, reason: "Monitor ran recently.", lastMonitorAt: state.lastMonitorAt, checked: 0, transitions: [] };
  }
  const records = state.rules
    .filter((record) => record.active && (!owner || sameHash(record.ownerHash, owner)))
    .slice(0, 20);
  const transitions = [];
  for (const record of records) {
    try {
      const result = await evaluate(record.rule);
      const previous = record.lastStatus;
      const next = result.evaluation.status;
      const changed = statusChanged(previous, next) || previous === null;
      record.lastStatus = next;
      record.lastCheckedAt = result.evaluation.evaluatedAt;
      record.lastPriceUsd = result.market.priceUsd;
      record.lastReserveUsd = result.market.reserveUsd;
      record.lastBlockers = result.evaluation.blockers;
      record.updatedAt = new Date().toISOString();
      if (changed) {
        const event = {
          at: record.updatedAt,
          type: "decision",
          status: next,
          detail: `${result.token.symbol} $${result.market.priceUsd}; reserve $${Math.round(result.market.reserveUsd)}; blockers: ${result.evaluation.blockers.join(", ") || "none"}.`,
          source: result.source,
        };
        record.events = [...(record.events || []), event].slice(-50);
        transitions.push({ id: record.id, name: record.name, from: previous, to: next });
        if (next === "READY" || next === "BLOCKED") {
          event.alertDelivered = await sendAlert(record, result).catch(() => false);
        }
      }
      if (next === "EXPIRED") record.active = false;
    } catch (error) {
      record.lastCheckedAt = new Date().toISOString();
      record.events = [...(record.events || []), {
        at: record.lastCheckedAt,
        type: "error",
        status: record.lastStatus,
        detail: `Monitor check failed closed: ${error.message}`,
      }].slice(-50);
    }
  }
  state.lastMonitorAt = new Date().toISOString();
  await saveAgentState(state);
  return { skipped: false, scheduled, checked: records.length, transitions, lastMonitorAt: state.lastMonitorAt };
}

const securityHeaders = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'self'; img-src 'self' https: data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'",
};

function sendJson(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...securityHeaders,
  });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 64 * 1024) throw new HttpError(413, "Request body is too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
}

const mime = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8" };

export async function handler(request, response) {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`);
    if (request.method === "GET" && url.pathname === "/api/health") {
      return sendJson(response, 200, { ok: true, service: "contextgate", version: "0.1.0" });
    }
    if (request.method === "POST" && url.pathname === "/api/evaluate") {
      rateLimit(request, "evaluate", 30);
      return sendJson(response, 200, await evaluate(await readJson(request)));
    }
    if (request.method === "POST" && url.pathname === "/api/prepare-swap") {
      rateLimit(request, "prepare-swap", 10);
      return sendJson(response, 200, await prepareSwap(await readJson(request)));
    }
    if (request.method === "POST" && url.pathname === "/api/agent/rules") {
      rateLimit(request, "agent-create", 10);
      return sendJson(response, 201, await createAgentRule(request, await readJson(request)));
    }
    if (request.method === "GET" && url.pathname === "/api/agent/rules") {
      rateLimit(request, "agent-list", 30);
      return sendJson(response, 200, await listAgentRules(request));
    }
    if (request.method === "DELETE" && url.pathname === "/api/agent/rules") {
      rateLimit(request, "agent-delete", 10);
      return sendJson(response, 200, await deleteAgentRule(request, url.searchParams.get("id")));
    }
    if (request.method === "POST" && url.pathname === "/api/agent/run") {
      rateLimit(request, "agent-run", 6);
      return sendJson(response, 200, await runAgent({ owner: ownerHash(request) }));
    }
    if ((request.method === "GET" || request.method === "POST") && url.pathname === "/api/agent/monitor") {
      rateLimit(request, "agent-monitor", 4);
      return sendJson(response, 200, await runAgent({ scheduled: true }));
    }
    if (request.method !== "GET") return sendJson(response, 405, { error: "Method not allowed" });
    const pathname = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
    const publicRoot = join(root, "public");
    const file = join(publicRoot, pathname);
    if (file !== publicRoot && !file.startsWith(publicRoot + sep)) {
      return sendJson(response, 403, { error: "Forbidden" });
    }
    const body = await readFile(file);
    response.writeHead(200, {
      "content-type": mime[extname(file)] || "application/octet-stream",
      ...securityHeaders,
    });
    response.end(body);
  } catch (error) {
    const status = error.status || (error.code === "ENOENT" ? 404 : 400);
    sendJson(response, status, { error: error.message });
  }
}

const isMainModule = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMainModule) {
  createServer(handler).listen(port, host, () => {
    console.log(`ContextGate listening on http://${host}:${port}`);
  });
}

export default handler;
