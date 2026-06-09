// Test: Alpha Vantage — quote, sector, income statement, balance sheet, earnings
// Docs: https://www.alphavantage.co/documentation/
// Free tier: 25 requests/day — this script uses 5

const KEY = process.env.ALPHA_VINTAGE_API_KEY;
const BASE = "https://www.alphavantage.co/query";
const TICKER = "NVDA";

async function av(params) {
  const qs = new URLSearchParams({ ...params, apikey: KEY });
  const res = await fetch(`${BASE}?${qs}`);
  return res.json();
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function checkRateLimit(data, label) {
  const note = data?.Note || data?.Information;
  if (note) {
    console.error(`RATE LIMIT / ERROR on ${label}:`, note);
    return true;
  }
  return false;
}

// ── Global Quote ───────────────────────────────────────────────────────────
console.log(`\n=== GLOBAL QUOTE: ${TICKER} ===`);
const quoteData = await av({ function: "GLOBAL_QUOTE", symbol: TICKER });
if (!checkRateLimit(quoteData, "GLOBAL_QUOTE")) {
  const q = quoteData["Global Quote"];
  if (!q || !q["05. price"]) {
    console.error(
      "ERROR - unexpected shape:",
      JSON.stringify(quoteData).slice(0, 200),
    );
  } else {
    console.log({
      price: q["05. price"],
      change: q["09. change"],
      change_pct: q["10. change percent"],
      volume: q["06. volume"],
      latest_day: q["07. latest trading day"],
    });
  }
}

await delay(1000);

// ── Income Statement ───────────────────────────────────────────────────────
console.log(`\n=== INCOME STATEMENT: ${TICKER} (last 2 quarters) ===`);
const incomeData = await av({ function: "INCOME_STATEMENT", symbol: TICKER });
if (!checkRateLimit(incomeData, "INCOME_STATEMENT")) {
  const reports = incomeData?.quarterlyReports;
  if (!reports) {
    console.error(
      "ERROR - unexpected shape:",
      JSON.stringify(incomeData).slice(0, 200),
    );
  } else {
    reports.slice(0, 2).forEach((r) =>
      console.log({
        period: r.fiscalDateEnding,
        revenue: r.totalRevenue,
        grossProfit: r.grossProfit,
        netIncome: r.netIncome,
        ebitda: r.ebitda,
      }),
    );
  }
}

await delay(1000);

// ── Balance Sheet ──────────────────────────────────────────────────────────
console.log(`\n=== BALANCE SHEET: ${TICKER} (latest quarter) ===`);
const bsData = await av({ function: "BALANCE_SHEET", symbol: TICKER });
if (!checkRateLimit(bsData, "BALANCE_SHEET")) {
  const r = bsData?.quarterlyReports?.[0];
  if (!r) {
    console.error(
      "ERROR - unexpected shape:",
      JSON.stringify(bsData).slice(0, 200),
    );
  } else {
    console.log({
      period: r.fiscalDateEnding,
      totalAssets: r.totalAssets,
      totalLiabilities: r.totalLiabilities,
      equity: r.totalShareholderEquity,
      cash: r.cashAndCashEquivalentsAtCarryingValue,
      totalDebt: r.longTermDebt,
    });
  }
}

await delay(1000);

// ── Earnings ───────────────────────────────────────────────────────────────
console.log(`\n=== EARNINGS: ${TICKER} (last 4 quarters) ===`);
const earningsData = await av({ function: "EARNINGS", symbol: TICKER });
if (!checkRateLimit(earningsData, "EARNINGS")) {
  const reports = earningsData?.quarterlyEarnings;
  if (!reports) {
    console.error(
      "ERROR - unexpected shape:",
      JSON.stringify(earningsData).slice(0, 200),
    );
  } else {
    reports.slice(0, 4).forEach((r) =>
      console.log({
        period: r.fiscalDateEnding,
        reportedEPS: r.reportedEPS,
        estimatedEPS: r.estimatedEPS,
        surprise: r.surprise,
        surprisePct: r.surprisePercentage,
      }),
    );
  }
}
