import Link from "next/link";
import { PulseMark } from "@/components/pulse-mark";

const PLAYBOOKS = [
  {
    n: "01",
    trigger: "Should I be worried about my X position?",
    desc: "Checks your cost basis, today's quote, company news, and whether the move is sector-wide or stock-specific.",
  },
  {
    n: "02",
    trigger: "Which of my holdings are most exposed to [event]?",
    desc: "Scans your watchlist and positions, pulls live quotes, confirms the macro event, and ranks names by sensitivity.",
  },
  {
    n: "03",
    trigger: "How does my watchlist look today?",
    desc: "Pulls a live quote for every ticker and flags anything that moved meaningfully or is near its price target.",
  },
  {
    n: "04",
    trigger: "Research [company]",
    desc: "Builds a short note covering price action, recent news, insider activity, and sector context.",
  },
  {
    n: "05",
    trigger: "Is [stock] expensive vs its peers?",
    desc: "Pulls valuation multiples for the stock and its peer group and compares them directly.",
  },
];

const SOURCES = [
  ["Quotes & news", "Finnhub"],
  ["Financials", "Alpha Vantage"],
  ["Macro calendar", "Yahoo Finance RSS"],
  ["Insider trades", "SEC EDGAR"],
  ["Positions & watchlist", "Postgres"],
];

export default function Home() {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-24 px-6 py-16 sm:py-24">
      {/* Hero */}
      <section className="fade-up flex flex-col gap-8">
        <div className="flex items-center gap-3 font-mono text-xs uppercase tracking-[0.3em] text-text-muted">
          <span className="status-dot" />
          Personal portfolio research agent
        </div>

        <h1 className="font-display text-4xl font-bold leading-tight tracking-tight text-text sm:text-6xl">
          Know what actually
          <br />
          moved your <span className="text-accent">portfolio</span> today.
        </h1>

        <PulseMark className="h-8 w-full max-w-md text-accent" />

        <p className="max-w-xl text-sm leading-relaxed text-text-muted sm:text-base">
          Market Pulse watches your real positions and watchlist, then pulls live
          quotes, news, sector moves, and macro events through an MCP toolchain —
          so when you ask &ldquo;should I be worried?&rdquo; the answer is built from real
          data, not a guess.
        </p>

        <div className="flex flex-wrap gap-3 font-mono text-sm">
          <Link
            href="/research"
            className="rounded-sm border border-accent bg-accent-soft px-5 py-2.5 font-semibold text-accent transition-colors hover:bg-accent hover:text-bg"
          >
            Open Research →
          </Link>
          <Link
            href="/portfolio"
            className="rounded-sm border border-border-strong px-5 py-2.5 text-text transition-colors hover:border-accent hover:text-accent"
          >
            Manage Portfolio
          </Link>
        </div>
      </section>

      {/* Playbooks */}
      <section className="flex flex-col gap-6">
        <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
          <h2 className="font-display text-lg font-bold uppercase tracking-[0.2em] text-text">
            Playbooks
          </h2>
          <span className="font-mono text-xs text-text-faint">5 question patterns the agent recognizes</span>
        </div>

        <div className="flex flex-col">
          {PLAYBOOKS.map(p => (
            <div
              key={p.n}
              className="group grid grid-cols-[3rem_1fr] gap-4 border-b border-border py-4 transition-colors last:border-b-0 hover:bg-surface sm:grid-cols-[3rem_minmax(0,18rem)_1fr]"
            >
              <span className="font-display text-sm font-bold text-accent-dim transition-colors group-hover:text-accent">
                {p.n}
              </span>
              <p className="font-mono text-sm text-text">&ldquo;{p.trigger}&rdquo;</p>
              <p className="text-sm leading-relaxed text-text-muted">{p.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Data sources */}
      <section className="flex flex-col gap-6">
        <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
          <h2 className="font-display text-lg font-bold uppercase tracking-[0.2em] text-text">
            Live Data Sources
          </h2>
          <span className="font-mono text-xs text-text-faint">via MCP tool calls</span>
        </div>

        <div className="grid grid-cols-1 gap-px overflow-hidden rounded-sm border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {SOURCES.map(([label, source]) => (
            <div key={label} className="flex flex-col gap-1 bg-surface px-5 py-4">
              <span className="font-mono text-xs uppercase tracking-[0.15em] text-text-faint">{label}</span>
              <span className="font-display text-sm font-bold text-text">{source}</span>
            </div>
          ))}
        </div>

        <p className="font-mono text-xs leading-relaxed text-text-faint">
          Every figure in a research answer is sourced from one of these tools at
          request time — nothing is invented or estimated by the model.
        </p>
      </section>
    </div>
  );
}
