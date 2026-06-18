import { getDb } from '../db'
import { embedQuery, toVectorLiteral } from '../embeddings'

export interface FilingChunkHit {
  source: string
  section: string | null
  filingDate: string | null
  chunkIndex: number
  similarity: number
  url: string | null
  text: string
}

// Semantic search over ingested SEC-filing chunks for a ticker.
// Embeds the query (RETRIEVAL_QUERY), then cosine-ranks chunks in pgvector.
export async function searchFilingsData(
  ticker: string,
  query: string,
  k = 5
): Promise<{ ticker: string; query: string; matches: FilingChunkHit[] }> {
  const queryVec = toVectorLiteral(await embedQuery(query))

  const { rows } = await getDb().query(
    `SELECT source, section, filing_date, chunk_index, chunk_text, url,
            1 - (embedding <=> $1::vector) AS similarity
       FROM filing_chunks
      WHERE ticker = $2
      ORDER BY embedding <=> $1::vector
      LIMIT $3`,
    [queryVec, ticker.toUpperCase(), k]
  )

  if (rows.length === 0) {
    throw new Error(
      `No ingested filings for ${ticker.toUpperCase()}. Run "npm run ingest:filings" first.`
    )
  }

  return {
    ticker: ticker.toUpperCase(),
    query,
    matches: rows.map(r => ({
      source: r.source,
      section: r.section,
      filingDate: r.filing_date ? new Date(r.filing_date).toISOString().slice(0, 10) : null,
      chunkIndex: r.chunk_index,
      similarity: Number(r.similarity),
      url: r.url,
      text: r.chunk_text,
    })),
  }
}
