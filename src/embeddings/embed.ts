import { GoogleGenerativeAI } from "@google/generative-ai";
import pg from "pg";
import type { LoadedDocument } from "../loaders/loader.js";

const EMBED_MODEL = "gemini-embedding-001";
const CHUNK_SIZE = 512;
const CHUNK_OVERLAP = 64;
const BATCH_SIZE = 50;
const EMBEDDING_DIM = 768;
/** Delay (ms) between embed API calls to avoid 429 rate limits. Set EMBED_DELAY_MS in .env to override. */
const EMBED_DELAY_MS = Number(process.env.EMBED_DELAY_MS) || 1500;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Rough tokenization: split on whitespace and punctuation for chunk size limit.
 * Target ~4 chars per token.
 */
function chunkText(text: string, maxTokens: number, overlapTokens: number): string[] {
  const maxChars = maxTokens * 4;
  const overlapChars = overlapTokens * 4;
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maxChars, text.length);
    if (end < text.length) {
      const breakAt = text.lastIndexOf("\n\n", end) || text.lastIndexOf("\n", end) || text.lastIndexOf(" ", end);
      if (breakAt > start) end = breakAt + 1;
    }
    const slice = text.slice(start, end).trim();
    if (slice) chunks.push(slice);
    start = end - (end < text.length ? overlapChars : 0);
    if (start >= text.length) break;
  }
  return chunks;
}

export function chunkDocument(doc: LoadedDocument): { content: string; source: string }[] {
  const parts = chunkText(doc.content, CHUNK_SIZE, CHUNK_OVERLAP);
  return parts.map((content) => ({ content, source: doc.source }));
}

/**
 * Embed one or more texts via embedContent (one embedding per text).
 */
async function embedTexts(genAI: GoogleGenerativeAI, texts: string[]): Promise<number[][]> {
  const model = genAI.getGenerativeModel({ model: EMBED_MODEL });
  const results: number[][] = [];
  for (let i = 0; i < texts.length; i++) {
    if (i > 0) await delay(EMBED_DELAY_MS);
    const res = await model.embedContent({
      content: { role: "user", parts: [{ text: texts[i] }] },
      outputDimensionality: EMBEDDING_DIM,
    } as Parameters<typeof model.embedContent>[0]);
    const values = res.embedding?.values;
    if (values && values.length === EMBEDDING_DIM) results.push(values);
  }
  return results;
}

export async function embedChunks(
  genAI: GoogleGenerativeAI,
  chunks: { content: string; source: string }[]
): Promise<number[][]> {
  const all: number[][] = [];
  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE);
    const texts = batch.map((c) => c.content);
    const vecs = await embedTexts(genAI, texts);
    all.push(...vecs);
  }
  return all;
}

export async function ingestIntoPg(
  pool: pg.Pool,
  chunks: { content: string; source: string }[],
  embeddings: number[][]
): Promise<void> {
  if (chunks.length !== embeddings.length) {
    throw new Error(`Chunk count (${chunks.length}) != embedding count (${embeddings.length})`);
  }
  const client = await pool.connect();
  try {
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const vec = embeddings[i];
      const vecStr = `[${vec.join(",")}]`;
      await client.query(
        `INSERT INTO documents (source, chunk_idx, content, embedding) VALUES ($1, $2, $3, $4)`,
        [chunk.source, i, chunk.content, vecStr]
      );
    }
  } finally {
    client.release();
  }
}
