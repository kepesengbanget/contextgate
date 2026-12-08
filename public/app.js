const form = document.querySelector("#rule-form");
const statusEl = document.querySelector("#status");
const summaryEl = document.querySelector("#summary");
const sourceEl = document.querySelector("#source");
const metricsEl = document.querySelector("#metrics");
const checksEl = document.querySelector("#checks");
const prepareButton = document.querySelector("#prepare");
const receiptButton = document.querySelector("#receipt");
const unsignedEl = document.querySelector("#unsigned");
let timer = null;
let lastStatus = null;
let lastResult = null;
let evaluating = false;
let evaluationQueued = false;
let preparedUnsigned = null;

const escapeHtml = (value) => String(value ?? "")
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#039;");

const money = (value) => {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const amount = Number(value);
  const digits = Math.abs(amount) > 0 && Math.abs(amount) < 1 ? 6 : 2;
  return `$${amount.toLocaleString("en-US", { maximumFractionDigits: digits })}`;
};
const number = (value, digits = 3) => {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const amount = Number(value);
  if (amount !== 0 && Math.abs(amount) < 0.0001) return amount.toPrecision(2);
  return amount.toLocaleString("en-US", { maximumFractionDigits: digits });
};

function ruleFromForm() {
  const data = Object.fromEntries(new FormData(form));
  for (const key of Object.keys(data)) {
    if (!["mint", "side", "condition", "expiresAt"].includes(key)) data[key] = Number(data[key]);
  }
  data.expiresAt = data.expiresAt ? new Date(data.expiresAt).toISOString() : null;
  return data;
}

function render(result) {
  const { token, market, pool, evaluation, quote } = result;
  lastResult = result;
  lastStatus = evaluation.status;
  statusEl.textContent = evaluation.status;
  statusEl.className = `status ${evaluation.status.toLowerCase()}`;
  const blockerText = evaluation.blockers.length ? ` Blocked by: ${evaluation.blockers.join(", ")}.` : "";
  summaryEl.textContent = `${token.symbol} is ${money(market.priceUsd)}. Best pool: ${pool.name} on ${pool.dex}. Order value: ${money(evaluation.orderUsd)}.${blockerText}`;
  sourceEl.textContent = `${result.source} · Pool ${pool.address} · Evaluated ${new Date(evaluation.evaluatedAt).toLocaleString()}`;
  metricsEl.innerHTML = [
    ["Price", money(market.priceUsd)],
    ["Pool reserve", money(market.reserveUsd)],
    ["24h pool volume", money(market.volume24hUsd)],
    ["GT Score", number(market.gtScore, 1)],
    ["Top-10 holders", `${number(market.top10HolderPct, 2)}%`],
    ["Jupiter impact", quote ? `${number(quote.priceImpactPct, 4)}%` : "No quote"],
  ].map(([label, value]) => `<div class="metric"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join("");
  checksEl.innerHTML = evaluation.checks.map((check) => `
    <div class="check ${check.pass ? "pass" : "fail"}">
      <span class="icon">${check.pass ? "✓" : "×"}</span>
      <div><strong>${escapeHtml(check.label)}</strong><small>${escapeHtml(check.detail)}</small><em>${escapeHtml(typeof check.actual === "number" ? number(check.actual, 4) : check.actual ?? "—")}<br>limit ${escapeHtml(check.limit)}</em></div>
    </div>`).join("");
  prepareButton.disabled = evaluation.status !== "READY";
  receiptButton.disabled = false;
}

async function evaluate() {
  if (evaluating) {
    evaluationQueued = true;
    return;
  }
  evaluating = true;
  statusEl.textContent = "CHECKING";
  statusEl.className = "status idle";
  prepareButton.disabled = true;
  try {
    const response = await fetch("/api/evaluate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(ruleFromForm()),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Evaluation failed");
    render(result);
    if (result.evaluation.status === "READY" && "Notification" in window && Notification.permission === "granted") {
      new Notification("ContextGate READY", { body: "Price trigger and every market guardrail passed." });
    }
  } catch (error) {
    statusEl.textContent = "ERROR";
    statusEl.className = "status blocked";
    summaryEl.textContent = error.message;
  } finally {
    evaluating = false;
    if (evaluationQueued) {
      evaluationQueued = false;
      evaluate();
    }
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  evaluate();
});

const tokenPresets = {
  jup: { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", amount: "100", triggerPriceUsd: "0.19" },
  sol: { mint: "So11111111111111111111111111111111111111112", amount: "1", triggerPriceUsd: "100" },
  bonk: { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", amount: "1000000", triggerPriceUsd: "0.000001" },
  wif: { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", amount: "100", triggerPriceUsd: "0.1" },
};
document.querySelectorAll("[data-token]").forEach((button) => {
  button.addEventListener("click", () => {
    const preset = tokenPresets[button.dataset.token];
    const fields = form.elements;
    fields.mint.value = preset.mint;
    fields.side.value = "sell";
    fields.amount.value = preset.amount;
    fields.condition.value = "above";
    fields.triggerPriceUsd.value = preset.triggerPriceUsd;
    fields.minReserveUsd.value = "100000";
    evaluate();
  });
});

document.querySelectorAll("[data-preset]").forEach((button) => {
  button.addEventListener("click", () => {
    const fields = form.elements;
    fields.mint.value = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
    fields.side.value = "sell";
    fields.amount.value = "100";
    fields.condition.value = "above";
    fields.minReserveUsd.value = "100000";
    if (button.dataset.preset === "ready") fields.triggerPriceUsd.value = "0.19";
    if (button.dataset.preset === "wait") fields.triggerPriceUsd.value = "10";
    if (button.dataset.preset === "blocked") {
      fields.triggerPriceUsd.value = "0.19";
      fields.minReserveUsd.value = "100000000";
    }
    evaluate();
  });
});

document.querySelector("#auto").addEventListener("change", async (event) => {
  clearInterval(timer);
  if (!event.target.checked) return;
  if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission();
  await evaluate();
  timer = setInterval(evaluate, 30_000);
});

receiptButton.addEventListener("click", () => {
  if (!lastResult) return;
  const receipt = {
    product: "ContextGate",
    generatedAt: new Date().toISOString(),
    rule: lastResult.rule,
    token: lastResult.token,
    market: lastResult.market,
    pool: lastResult.pool,
    quote: lastResult.quote,
    evaluation: lastResult.evaluation,
    source: lastResult.source,
    attribution: lastResult.attribution,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(receipt, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `contextgate-${lastResult.evaluation.status.toLowerCase()}-receipt.json`;
  link.click();
  URL.revokeObjectURL(url);
});

prepareButton.addEventListener("click", async () => {
  unsignedEl.value = "Re-checking guardrails and preparing unsigned transaction…";
  try {
    const response = await fetch("/api/prepare-swap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        rule: ruleFromForm(),
        userPublicKey: document.querySelector("#wallet").value.trim(),
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Preparation failed");
    render(result);
    unsignedEl.value = result.prepared
      ? result.unsignedTransactionBase64
      : `Not prepared: decision changed to ${result.evaluation.status}.`;
    preparedUnsigned = result.prepared ? result.unsignedTransactionBase64 : null;
    document.querySelector("#sign-send").disabled = !result.prepared;
  } catch (error) {
    unsignedEl.value = error.message;
  }
});



const agentStatusEl = document.querySelector("#agent-status");
const agentRulesEl = document.querySelector("#agent-rules");
let walletProvider = null;

function ownerToken(create = false) {
  let token = localStorage.getItem("contextgate-agent-owner-token");
  if (!token && create) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    token = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    localStorage.setItem("contextgate-agent-owner-token", token);
  }
  return token;
}

async function agentFetch(path, options = {}) {
  const token = ownerToken(true);
  const response = await fetch(path, {
    ...options,
    headers: {
      "content-type": "application/json",
      "x-agent-owner-token": token,
      ...(options.headers || {}),
    },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Agent Mode request failed");
  return result;
}

function renderAgentRules(payload) {
  const rules = payload.rules || [];
  agentStatusEl.textContent = payload.persistent
    ? `Persistent storage connected. Last server monitor: ${payload.lastMonitorAt ? new Date(payload.lastMonitorAt).toLocaleString() : "not run yet"}.`
    : "Persistent storage is not configured on this deployment; Agent Mode is using temporary server memory.";
  if (!rules.length) {
    agentRulesEl.innerHTML = '<div class="agent-empty">No saved Agent Mode rules in this browser yet.</div>';
    return;
  }
  agentRulesEl.innerHTML = rules.map((record) => `
    <article class="agent-rule">
      <div class="agent-rule-head">
        <strong>${escapeHtml(record.name)}</strong>
        <span class="status ${escapeHtml((record.lastStatus || "idle").toLowerCase())}">${escapeHtml(record.lastStatus || "NOT CHECKED")}</span>
      </div>
      <div class="source">${escapeHtml(record.rule.side)} ${escapeHtml(record.rule.amount)} · trigger ${escapeHtml(record.rule.condition)} $${escapeHtml(record.rule.triggerPriceUsd)} · alert ${record.alertConfigured ? "configured" : "not configured"} · last check ${record.lastCheckedAt ? escapeHtml(new Date(record.lastCheckedAt).toLocaleString()) : "never"}</div>
      <div class="agent-events">${(record.events || []).slice(-5).reverse().map((event) => `
        <div class="agent-event"><span>${escapeHtml(new Date(event.at).toLocaleString())}</span><strong>${escapeHtml(event.status || event.type)}</strong><small>${escapeHtml(event.detail)}</small></div>`).join("")}
      </div>
      <button type="button" data-agent-delete="${escapeHtml(record.id)}">Delete saved rule</button>
    </article>`).join("");
  agentRulesEl.querySelectorAll("[data-agent-delete]").forEach((button) => {
    button.addEventListener("click", async () => {
      await agentFetch(`/api/agent/rules?id=${encodeURIComponent(button.dataset.agentDelete)}`, { method: "DELETE" });
      await refreshAgentRules();
    });
  });
}

async function refreshAgentRules() {
  if (!ownerToken(false)) {
    agentRulesEl.innerHTML = '<div class="agent-empty">Save a rule to activate persistent Agent Mode for this browser.</div>';
    return;
  }
  renderAgentRules(await agentFetch("/api/agent/rules"));
}

document.querySelector("#agent-save").addEventListener("click", async () => {
  agentStatusEl.textContent = "Saving rule to persistent Agent Mode…";
  try {
    await agentFetch("/api/agent/rules", {
      method: "POST",
      body: JSON.stringify({
        name: document.querySelector("#agent-name").value,
        rule: ruleFromForm(),
        walletPublicKey: document.querySelector("#wallet").value.trim(),
        alertWebhookUrl: document.querySelector("#agent-webhook").value.trim(),
      }),
    });
    await agentFetch("/api/agent/run", { method: "POST", body: "{}" });
    await refreshAgentRules();
  } catch (error) {
    agentStatusEl.textContent = error.message;
  }
});

document.querySelector("#agent-run").addEventListener("click", async () => {
  agentStatusEl.textContent = "Agent is checking saved rules against CoinGecko and Jupiter…";
  try {
    const result = await agentFetch("/api/agent/run", { method: "POST", body: "{}" });
    agentStatusEl.textContent = `Checked ${result.checked} saved rule(s); ${result.transitions.length} transition(s).`;
    await refreshAgentRules();
  } catch (error) {
    agentStatusEl.textContent = error.message;
  }
});

document.querySelector("#agent-refresh").addEventListener("click", () => refreshAgentRules().catch((error) => {
  agentStatusEl.textContent = error.message;
}));

document.querySelector("#connect-wallet").addEventListener("click", async () => {
  const status = document.querySelector("#wallet-status");
  walletProvider = window.solana?.isPhantom ? window.solana : window.solflare;
  if (!walletProvider) {
    status.textContent = "Phantom or Solflare was not detected in this browser. You can still paste a public key and prepare an unsigned transaction.";
    return;
  }
  try {
    const connected = await walletProvider.connect();
    const publicKey = connected?.publicKey || walletProvider.publicKey;
    document.querySelector("#wallet").value = publicKey.toString();
    status.textContent = `Wallet connected: ${publicKey.toString()}`;
  } catch (error) {
    status.textContent = error.message || "Wallet connection was rejected.";
  }
});

document.querySelector("#sign-send").addEventListener("click", async () => {
  const status = document.querySelector("#wallet-status");
  if (!walletProvider) {
    status.textContent = "Connect Phantom or Solflare first.";
    return;
  }
  const unsigned = preparedUnsigned || unsignedEl.value.trim();
  if (!unsigned) return;
  const rule = ruleFromForm();
  const confirmed = confirm(`Review in your wallet before signing.\n\n${rule.side.toUpperCase()} ${rule.amount} for mint ${rule.mint}\nTrigger ${rule.condition} $${rule.triggerPriceUsd}\n\nContextGate will not sign for you. Continue to wallet approval?`);
  if (!confirmed) return;
  try {
    status.textContent = "Loading Solana transaction decoder…";
    const { VersionedTransaction } = window.solanaWeb3;
    const bytes = Uint8Array.from(atob(unsigned), (char) => char.charCodeAt(0));
    const transaction = VersionedTransaction.deserialize(bytes);
    const result = await walletProvider.signAndSendTransaction(transaction);
    const signature = result?.signature || result;
    status.innerHTML = `Transaction submitted by your wallet: <a href="https://solscan.io/tx/${escapeHtml(signature)}" target="_blank" rel="noreferrer">${escapeHtml(signature)}</a>`;
  } catch (error) {
    status.textContent = error.message || "Wallet signing was rejected or failed.";
  }
});

evaluate();
refreshAgentRules().catch(() => {});
