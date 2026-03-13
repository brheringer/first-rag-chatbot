import "dotenv/config";
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { FunctionCallingMode, GoogleGenerativeAI } from "@google/generative-ai";
import pg from "pg";
import { retrieve } from "../retrieval/retriever.js";
import { TOOL_DECLARATIONS, runTool, type ToolContext } from "../tools/tools.js";

const CHAT_MODEL = "gemini-2.5-flash-lite";
const TOP_K = 5;

function buildContext(chunks: { content: string; source: string | null }[]): string {
  return chunks
    .map((c) => `[Source: ${c.source ?? "unknown"}]\n${c.content}`)
    .join("\n\n---\n\n");
}

async function main() {
  const apiKey = process.env.GOOGLE_API_KEY;
  const connectionString = process.env.DATABASE_URL;
  if (!apiKey || !connectionString) {
    console.error("Set GOOGLE_API_KEY and DATABASE_URL in .env");
    process.exit(1);
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const pool = new pg.Pool({ connectionString });
  const rl = readline.createInterface({ input, output });
  const toolCtx: ToolContext = { pool, genAI };

  const systemInstruction = `You are a helpful assistant with access to retrieved document chunks and tools. You can use read_file to read files, search_docs to search the knowledge base, and get_current_date for the current date. Answer based on context and tool results when relevant.`;

  const model = genAI.getGenerativeModel({
    model: CHAT_MODEL,
    systemInstruction,
    tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
    toolConfig: { functionCallingConfig: { mode: FunctionCallingMode.AUTO } },
  });

  console.log("RAG Chat (Gemini + pgvector + tools). Type 'exit' or 'quit' to stop.\n");

  while (true) {
    const line = await rl.question("You: ").catch(() => null);
    if (line == null) break;
    const query = line.trim();
    if (!query) continue;
    if (query.toLowerCase() === "exit" || query.toLowerCase() === "quit") break;

    try {
      const chunks = await retrieve(pool, genAI, query, TOP_K);
      const context = buildContext(chunks);
      const userContent = context
        ? `Context from documents:\n\n${context}\n\nUser question: ${query}`
        : `(No relevant documents found.)\n\nUser question: ${query}`;

      const chat = model.startChat();
      let result = await chat.sendMessage(userContent);
      const maxToolRounds = 5;
      let rounds = 0;

      while (rounds < maxToolRounds) {
        const functionCalls = result.response.functionCalls?.();
        if (!functionCalls?.length) break;
        const responseParts = [];
        for (const fc of functionCalls) {
          const output = await runTool(fc.name, fc.args as Record<string, unknown>, toolCtx);
          responseParts.push({ functionResponse: { name: fc.name, response: output } });
        }
        result = await chat.sendMessage(responseParts);
        rounds++;
      }

      const text = result.response.text?.();
      if (text) {
        console.log("Assistant:", text, "\n");
      }
    } catch (err) {
      console.error("Error:", err);
    }
  }

  rl.close();
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
