import Link from "next/link";
import { PulseMark } from "@/components/pulse-mark";
import { LatestCall } from "@/components/latest-call";

const PIPELINE = [
  {
    n: "01",
    title: "Analysts gather real data",
    desc: "Fundamentals (incl. the SEC 10-K via RAG), news & sentiment, and market context — each an LLM agent calling live data tools.",
  },
  {
    n: "02",
    title: "Bull vs Bear debate",
    desc: "Two researchers argue the case to buy and the case to avoid, using only the analyst findings.",
  },
  {
    n: "03",
    title: "Memory & reflection",
    desc: "The firm recalls its own prior NVDA calls and how they actually played out, and factors that in.",
  },
  {
    n: "04",
    title: "Trader proposes",
    desc: "Weighs the findings, debate, and memory into a BUY / SELL / HOLD call with a conviction level.",
  },
  {
    n: "05",
    title: "Risk manager gates",
    desc: "The final check — approves the call or downgrades it. Nothing trades without approval.",
  },
  {
    n: "06",
    title: "Guarded paper trade",
    desc: "On an approved BUY/SELL, a position-sized paper order goes to Alpaca — or a logged skip if a guard blocks it.",
  },
];

const GUARDRAILS = [
  ["Paper only", "No real capital is ever at risk."],
  ["Position cap", "Max 5% of equity per position — sized in code, not by the model."],
  ["Trade cap", "At most 3 trades per day."],
  ["Risk approval", "No risk-manager approval, no trade."],
  ["Deterministic data", "Every number comes from a tool — never invented by the LLM."],
];

const STACK = [
  ["Orchestration", "Multi-agent firm"],
  ["Retrieval", "RAG over SEC filings (pgvector)"],
  ["Memory", "Decision log + reflection"],
  ["Autonomy", "Vercel Cron, weekday open"],
  ["Execution", "Alpaca paper API"],
  ["Models", "Groq (free tier)"],
];

export default function Home() {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-24 px-6 py-16 sm:py-24">
      {/* Hero */}
      <section className="fade-up flex flex-col gap-8">
        <div className="flex items-center gap-3 font-mono text-xs uppercase tracking-[0.3em] text-text-muted">
          <span className="status-dot" />
          Autonomous multi-agent paper trader
        </div>

        <h1 className="font-display text-4xl font-bold leading-tight tracking-tight text-text sm:text-6xl">
          An AI trading firm
          <br />
          that <span className="text-accent">runs itself.</span>
        </h1>

        <PulseMark className="h-8 w-full max-w-md text-accent" />

        <p className="max-w-xl text-sm leading-relaxed text-text-muted sm:text-base">
          Every market day, a team of LLM agents researches <span className="text-text">NVDA</span>,
          debates it, recalls how its past calls turned out, and makes a BUY / SELL / HOLD
          decision &mdash; then places a guarded paper trade on Alpaca. No prompt, no human in the
          loop.
        </p>

        <LatestCall />

        <div className="flex flex-wrap gap-3 font-mono text-sm">
          <Link
            href="/activity"
            className="rounded-sm border border-accent bg-accent-soft px-5 py-2.5 font-semibold text-accent transition-colors hover:bg-accent hover:text-bg"
          >
            View decision log &rarr;
          </Link>
        </div>
      </section>

      {/* Pipeline */}
      <section className="flex flex-col gap-6">
        <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
          <h2 className="font-display text-lg font-bold uppercase tracking-[0.2em] text-text">
            How a run works
          </h2>
          <span className="font-mono text-xs text-text-faint">one cron tick, ~10s, no human</span>
        </div>

        <div className="flex flex-col">
          {PIPELINE.map(step => (
            <div
              key={step.n}
              className="group grid grid-cols-[3rem_1fr] gap-4 border-b border-border py-4 transition-colors last:border-b-0 hover:bg-surface sm:grid-cols-[3rem_minmax(0,14rem)_1fr]"
            >
              <span className="font-display text-sm font-bold text-accent-dim transition-colors group-hover:text-accent">
                {step.n}
              </span>
              <p className="font-mono text-sm text-text">{step.title}</p>
              <p className="text-sm leading-relaxed text-text-muted">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Guardrails */}
      <section className="flex flex-col gap-6">
        <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
          <h2 className="font-display text-lg font-bold uppercase tracking-[0.2em] text-text">
            Guardrails
          </h2>
          <span className="font-mono text-xs text-text-faint">the one write-action is fenced</span>
        </div>

        <div className="flex flex-col">
          {GUARDRAILS.map(([label, desc]) => (
            <div
              key={label}
              className="grid grid-cols-[minmax(0,12rem)_1fr] gap-4 border-b border-border py-3 last:border-b-0"
            >
              <span className="font-mono text-sm text-accent">{label}</span>
              <span className="text-sm leading-relaxed text-text-muted">{desc}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Stack */}
      <section className="flex flex-col gap-6">
        <div className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
          <h2 className="font-display text-lg font-bold uppercase tracking-[0.2em] text-text">
            Under the hood
          </h2>
          <span className="font-mono text-xs text-text-faint">deployed on Vercel + Neon</span>
        </div>

        <div className="grid grid-cols-1 gap-px overflow-hidden rounded-sm border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {STACK.map(([label, value]) => (
            <div key={label} className="flex flex-col gap-1 bg-surface px-5 py-4">
              <span className="font-mono text-xs uppercase tracking-[0.15em] text-text-faint">{label}</span>
              <span className="font-display text-sm font-bold text-text">{value}</span>
            </div>
          ))}
        </div>

        <p className="font-mono text-xs leading-relaxed text-text-faint">
          A portfolio artifact demonstrating autonomous agents, RAG, memory, and guarded
          execution &mdash; sold on the architecture, never the P&amp;L.
        </p>
      </section>
    </div>
  );
}
