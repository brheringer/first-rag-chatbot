import { GoogleGenerativeAI } from "@google/generative-ai";
import pg from "pg";

const EMBED_MODEL = "gemini-embedding-001";
const EMBEDDING_DIM = 768;

export interface RetrievedChunk {
  content: string;
  source: string | null;
  score: number;
}

async function embedQuery(genAI: GoogleGenerativeAI, query: string): Promise<number[]> {
  const model = genAI.getGenerativeModel({ model: EMBED_MODEL });
  const res = await model.embedContent({
    content: { role: "user", parts: [{ text: query }] },
    outputDimensionality: EMBEDDING_DIM,
  } as Parameters<typeof model.embedContent>[0]);
  const values = res.embedding?.values;
  if (!values || values.length !== EMBEDDING_DIM) {
    throw new Error("Unexpected embedding dimensions");
  }
  return values;
}

export async function retrieve(
  pool: pg.Pool,
  genAI: GoogleGenerativeAI,
  query: string,
  topK: number = 5
): Promise<RetrievedChunk[]> {
  const embedding = await embedQuery(genAI, query);
  const vecStr = `[${embedding.join(",")}]`;
  const result = await pool.query<{ content: string; source: string | null; score: string }>(
    `SELECT content, source, 1 - (embedding <=> $1::vector) AS score
     FROM documents
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    [vecStr, topK]
  );
  return result.rows.map((r) => ({
    content: r.content,
    source: r.source,
    score: parseFloat(r.score),
  }));
}
