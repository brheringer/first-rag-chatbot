import "dotenv/config";
import { z } from "zod";
import { GoogleGenerativeAI } from "@google/generative-ai";
import pg from "pg";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { retrieve } from "../retrieval/retriever.js";
import { runTool } from "../tools/tools.js";

async function main() {
  const apiKey = process.env.GOOGLE_API_KEY;
  const connectionString = process.env.DATABASE_URL;
  if (!apiKey || !connectionString) {
    console.error("Set GOOGLE_API_KEY and DATABASE_URL in .env");
    process.exit(1);
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const pool = new pg.Pool({ connectionString });
  const toolCtx = { pool, genAI };

  const server = new McpServer({
    name: "rag-docs",
    version: "1.0.0",
  });

  server.registerTool("search_docs", {
    description: "Search the ingested document chunks for relevant context. Use when you need info from the knowledge base.",
    inputSchema: {
      query: z.string().describe("Search query for semantic retrieval"),
    },
  }, async ({ query }) => {
    const chunks = await retrieve(pool, genAI, query, 5);
    const text = chunks.map((c) => `[${c.source}]\n${c.content}`).join("\n\n---\n\n");
    return { content: [{ type: "text" as const, text }] };
  });

  server.registerTool("read_file", {
    description: "Read the contents of a file from disk.",
    inputSchema: {
      path: z.string().describe("File path (relative or absolute)"),
    },
  }, async ({ path }) => {
    const result = await runTool("read_file", { path }, toolCtx);
    if ("error" in result) {
      return { content: [{ type: "text" as const, text: String(result.error) }], isError: true };
    }
    return { content: [{ type: "text" as const, text: (result as { content?: string }).content ?? "" }] };
  });

  server.registerTool("get_current_date", {
    description: "Get the current date and time.",
    inputSchema: {},
  }, async () => {
    const result = await runTool("get_current_date", {}, toolCtx);
    return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
  });

  server.registerResource("docs-list", "docs://list", {}, async (uri) => {
    const r = await pool.query<{ source: string }>("SELECT DISTINCT source FROM documents ORDER BY source");
    const list = r.rows.map((row) => row.source).join("\n");
    return {
      contents: [{ uri: uri.toString(), mimeType: "text/plain", text: list || "(no documents ingested)" }],
    };
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
