-- Phase A (RAG) — pgvector + filing_chunks
-- Stores chunked SEC-filing text as 384-dim embeddings (local all-MiniLM-L6-v2)
-- for semantic retrieval via the search_filings tool.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS filing_chunks (
  id           SERIAL PRIMARY KEY,
  ticker       TEXT NOT NULL,
  source       TEXT NOT NULL,            -- e.g. '10-K', '10-Q'
  accession    TEXT NOT NULL,            -- EDGAR accession number = filing identity (for dedup)
  section      TEXT,                     -- e.g. 'Risk Factors'
  filing_date  DATE,
  chunk_index  INTEGER NOT NULL,
  chunk_text   TEXT NOT NULL,
  embedding    vector(384) NOT NULL,
  url          TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_filing_chunks_ticker ON filing_chunks(ticker);

-- HNSW cosine index for fast semantic search (no training step, good for small/medium corpora)
CREATE INDEX IF NOT EXISTS idx_filing_chunks_embedding
  ON filing_chunks USING hnsw (embedding vector_cosine_ops);
