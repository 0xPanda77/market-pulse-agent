// Embeddings — all-MiniLM-L6-v2, 384 dims, in two interchangeable backends:
//
//  - LOCAL (default, dev + ingestion): Transformers.js (~23MB model, offline,
//    no quota). Great locally, but the native onnxruntime is too heavy for a
//    Vercel serverless function bundle.
//  - HOSTED (prod query-time): the SAME model via the Hugging Face Inference API.
//    Same 384-dim space, so vectors stay compatible with locally-ingested data —
//    cosine ranking is unaffected (pgvector's <=> normalizes internally).
//
// We use hosted ONLY for query-time embeds (embedQuery), and only when running on
// Vercel (or USE_HOSTED_EMBEDDINGS=1 for local testing). Document ingestion
// (embedDocuments) always runs locally, since that script runs on your machine.

import type { FeatureExtractionPipeline } from '@xenova/transformers'

const MODEL = 'Xenova/all-MiniLM-L6-v2'
const HF_MODEL = 'sentence-transformers/all-MiniLM-L6-v2'
export const EMBEDDING_DIM = 384

// Use the hosted API for queries when a token is present AND we're on Vercel
// (where local onnxruntime won't load) or explicitly opted in for testing.
function hostedQueriesEnabled(): boolean {
  return (
    Boolean(process.env.HUGGINGFACE_TOKEN) &&
    Boolean(process.env.VERCEL || process.env.USE_HOSTED_EMBEDDINGS)
  )
}

// Embed a single query string via the HF Inference API (sentence-transformers
// models return the pooled 384-dim sentence embedding directly).
async function embedQueryHosted(text: string): Promise<number[]> {
  // HF's classic api-inference host is retired; use the Inference Providers
  // router (hf-inference) feature-extraction pipeline.
  const url = `https://router.huggingface.co/hf-inference/models/${HF_MODEL}/pipeline/feature-extraction`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.HUGGINGFACE_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ inputs: text }),
  })
  if (!res.ok) {
    throw new Error(`HF embeddings error: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`)
  }
  const data = (await res.json()) as number[] | number[][]
  // A single input returns number[]; be defensive if a nested array comes back.
  const vec = Array.isArray(data[0]) ? (data[0] as number[]) : (data as number[])
  if (!Array.isArray(vec) || vec.length !== EMBEDDING_DIM) {
    throw new Error(`HF embeddings: unexpected shape (len ${Array.isArray(vec) ? vec.length : 'n/a'})`)
  }
  return vec
}

let extractorPromise: Promise<FeatureExtractionPipeline> | null = null

// Dynamic import so the heavy @xenova/transformers (native onnxruntime) is only
// loaded when the LOCAL path actually runs — never bundled into / loaded by the
// Vercel serverless functions (which use the hosted query path instead).
function getExtractor(): Promise<FeatureExtractionPipeline> {
  if (!extractorPromise) {
    extractorPromise = import('@xenova/transformers').then(m =>
      m.pipeline('feature-extraction', MODEL)
    )
  }
  return extractorPromise
}

async function embed(texts: string[]): Promise<number[][]> {
  const extractor = await getExtractor()
  const output = await extractor(texts, { pooling: 'mean', normalize: true })
  return output.tolist() as number[][]
}

// Embed many document chunks for ingestion.
export async function embedDocuments(texts: string[]): Promise<number[][]> {
  const out: number[][] = []
  const BATCH = 32
  for (let i = 0; i < texts.length; i += BATCH) {
    out.push(...(await embed(texts.slice(i, i + BATCH))))
  }
  return out
}

// Embed a single search query. Uses the hosted API in prod (serverless-safe),
// local otherwise. Same model either way, so results stay comparable.
export async function embedQuery(text: string): Promise<number[]> {
  if (hostedQueriesEnabled()) return embedQueryHosted(text)
  const [vec] = await embed([text])
  return vec
}

// pgvector accepts a vector as a string literal like '[1,2,3]' cast to ::vector.
export function toVectorLiteral(vec: number[]): string {
  return `[${vec.join(',')}]`
}
