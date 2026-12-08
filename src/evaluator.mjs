const finite = (value) => Number.isFinite(Number(value)) ? Number(value) : null;

function check(id, label, pass, actual, limit, detail, severity = "hard") {
  return { id, label, pass: Boolean(pass), actual, limit, detail, severity };
}

export function evaluateRule(rule, market, quote, now = Date.now()) {
  const price = finite(market.priceUsd);
  const reserve = finite(market.reserveUsd);
  const volume24h = finite(market.volume24hUsd);
  const amount = finite(rule.amount);
  const orderUsd = rule.side === "buy" ? amount : amount * price;
  const triggerPrice = finite(rule.triggerPriceUsd);
  const triggerMet = price !== null && triggerPrice !== null && (
    rule.condition === "above" ? price >= triggerPrice : price <= triggerPrice
  );
  const expired = rule.expiresAt ? now > Date.parse(rule.expiresAt) : false;

  const orderReservePct = reserve > 0 ? (orderUsd / reserve) * 100 : Infinity;
  const priceImpactPct = finite(quote?.priceImpactPct);
  const quoteUsd = finite(quote?.swapUsdValue);
  const quoteDeviationPct = quoteUsd !== null && orderUsd > 0
    ? Math.abs(quoteUsd - orderUsd) / orderUsd * 100
    : null;
  const volatilityPct = finite(market.volatility1hPct);
  const dataAgeSeconds = market.latestTradeAt
    ? Math.max(0, (now - Date.parse(market.latestTradeAt)) / 1000)
    : null;
  const volumeReserveRatio = reserve > 0 && volume24h !== null ? volume24h / reserve : null;
  const top10Pct = finite(market.top10HolderPct);
  const gtScore = finite(market.gtScore);

  const checks = [
    check(
      "trigger",
      "Price trigger",
      triggerMet,
      price,
      triggerPrice,
      triggerMet
        ? `Price is ${rule.condition} the trigger.`
        : `Waiting for price to move ${rule.condition} $${triggerPrice}.`,
      "trigger",
    ),
    check(
      "liquidity",
      "Pool liquidity",
      reserve !== null && reserve >= rule.minReserveUsd,
      reserve,
      rule.minReserveUsd,
      reserve === null ? "Liquidity data is missing; failing closed." : `Best pool reserve is $${Math.round(reserve).toLocaleString("en-US")}.`,
    ),
    check(
      "order-size",
      "Order size vs pool",
      Number.isFinite(orderReservePct) && orderReservePct <= rule.maxOrderReservePct,
      orderReservePct,
      rule.maxOrderReservePct,
      `Order is ${orderReservePct.toFixed(3)}% of best-pool reserve.`,
    ),
    check(
      "price-impact",
      "Jupiter price impact",
      priceImpactPct !== null && priceImpactPct <= rule.maxPriceImpactPct,
      priceImpactPct,
      rule.maxPriceImpactPct,
      priceImpactPct === null ? "No executable Jupiter quote; failing closed." : `Quoted price impact is ${priceImpactPct !== 0 && Math.abs(priceImpactPct) < 0.0001 ? priceImpactPct.toPrecision(2) : priceImpactPct.toFixed(4)}%.`,
    ),
    check(
      "quote-deviation",
      "Quote vs CoinGecko value",
      quoteDeviationPct !== null && quoteDeviationPct <= rule.maxQuoteDeviationPct,
      quoteDeviationPct,
      rule.maxQuoteDeviationPct,
      quoteDeviationPct === null ? "Quote value cannot be verified; failing closed." : `Quote deviates ${quoteDeviationPct.toFixed(3)}% from CoinGecko-valued size.`,
    ),
    check(
      "volatility",
      "One-hour range",
      volatilityPct !== null && volatilityPct <= rule.maxVolatility1hPct,
      volatilityPct,
      rule.maxVolatility1hPct,
      volatilityPct === null ? "OHLCV data is missing; failing closed." : `One-hour high-low range is ${volatilityPct.toFixed(3)}%.`,
    ),
    check(
      "volume",
      "24h pool volume",
      volume24h !== null && volume24h >= rule.minVolume24hUsd,
      volume24h,
      rule.minVolume24hUsd,
      volume24h === null ? "Volume data is missing; failing closed." : `Best-pool 24h volume is $${Math.round(volume24h).toLocaleString("en-US")}.`,
    ),
    check(
      "volume-quality",
      "Volume / liquidity sanity",
      volumeReserveRatio !== null && volumeReserveRatio <= rule.maxVolumeReserveRatio,
      volumeReserveRatio,
      rule.maxVolumeReserveRatio,
      volumeReserveRatio === null ? "Volume quality cannot be verified; failing closed." : `24h volume is ${volumeReserveRatio.toFixed(2)}x pool reserve.`,
    ),
    check(
      "freshness",
      "Market data freshness",
      dataAgeSeconds !== null && dataAgeSeconds <= rule.maxDataAgeSeconds,
      dataAgeSeconds,
      rule.maxDataAgeSeconds,
      dataAgeSeconds === null ? "Latest trade time is missing; failing closed." : `Latest pool trade was ${Math.round(dataAgeSeconds)}s ago.`,
    ),
    check(
      "holders",
      "Top-10 holder concentration",
      top10Pct !== null && top10Pct <= rule.maxTop10HolderPct,
      top10Pct,
      rule.maxTop10HolderPct,
      top10Pct === null ? "Holder distribution is missing; failing closed." : `Top 10 holders control ${top10Pct.toFixed(2)}%.`,
    ),
    check(
      "gt-score",
      "CoinGecko GT Score",
      gtScore !== null && gtScore >= rule.minGtScore,
      gtScore,
      rule.minGtScore,
      gtScore === null ? "GT Score is missing; failing closed." : `GT Score is ${gtScore.toFixed(1)}.`,
    ),
    check(
      "authorities",
      "Mint / freeze authority",
      market.mintAuthority === "no" && market.freezeAuthority === "no",
      `${market.mintAuthority ?? "unknown"} / ${market.freezeAuthority ?? "unknown"}`,
      "no / no",
      `Mint authority: ${market.mintAuthority ?? "unknown"}; freeze authority: ${market.freezeAuthority ?? "unknown"}.`,
    ),
    check(
      "honeypot",
      "Honeypot signal",
      market.isHoneypot !== "yes",
      market.isHoneypot ?? "unknown",
      "not yes",
      `Honeypot signal: ${market.isHoneypot ?? "unknown"}.`,
    ),
  ];

  const hardFailures = checks.filter((item) => item.severity === "hard" && !item.pass);
  let status = "WAIT";
  if (expired) status = "EXPIRED";
  else if (triggerMet && hardFailures.length === 0) status = "READY";
  else if (triggerMet) status = "BLOCKED";

  return {
    status,
    triggerMet,
    expired,
    orderUsd,
    checks,
    blockers: hardFailures.map((item) => item.id),
    evaluatedAt: new Date(now).toISOString(),
  };
}
