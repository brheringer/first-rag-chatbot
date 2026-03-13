import "dotenv/config";
import pg from "pg";

const { Pool } = pg;

async function migrate() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("DATABASE_URL is not set in .env");
    process.exit(1);
  }

  const pool = new Pool({ connectionString });

  await pool.query(`
    CREATE EXTENSION IF NOT EXISTS vector;
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS documents (
      id        SERIAL PRIMARY KEY,
      source    TEXT,
      chunk_idx INT,
      content   TEXT,
      embedding vector(768)
    );
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS documents_embedding_hnsw_idx
    ON documents USING hnsw (embedding vector_cosine_ops);
  `);

  console.log("Migration complete: vector extension and documents table ready.");
  await pool.end();
}

migrate().catch((err) => {
  console.error(err);
  process.exit(1);
});
