import "dotenv/config";
import { GoogleGenerativeAI } from "@google/generative-ai";
import pg from "pg";
import { loadDocumentsFromDir } from "../src/loaders/loader.js";
import { chunkDocument, embedChunks, ingestIntoPg } from "../src/embeddings/embed.js";

async function main() {
  const docsDir = process.argv[2] ?? "./docs";
  const apiKey = process.env.GOOGLE_API_KEY;
  const connectionString = process.env.DATABASE_URL;

  if (!apiKey) {
    console.error("Set GOOGLE_API_KEY in .env");
    process.exit(1);
  }
  if (!connectionString) {
    console.error("Set DATABASE_URL in .env");
    process.exit(1);
  }

  console.log("Loading documents from", docsDir);
  const loaded = await loadDocumentsFromDir(docsDir);
  if (loaded.length === 0) {
    console.log("No documents found. Add .md, .txt, .pdf, or code files to", docsDir);
    process.exit(0);
  }

  const chunks: { content: string; source: string }[] = [];
  for (const doc of loaded) {
    chunks.push(...chunkDocument(doc));
  }
  console.log("Chunked into", chunks.length, "chunks");

  const genAI = new GoogleGenerativeAI(apiKey);
  console.log("Embedding...");
  const embeddings = await embedChunks(genAI, chunks);
  console.log("Got", embeddings.length, "embeddings");

  const pool = new pg.Pool({ connectionString });
  await ingestIntoPg(pool, chunks, embeddings);
  await pool.end();
  console.log("Ingest complete.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
