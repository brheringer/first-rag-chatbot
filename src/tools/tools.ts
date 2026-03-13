import { readFile } from "node:fs/promises";
import path from "node:path";
import { type FunctionDeclaration, type GoogleGenerativeAI, SchemaType } from "@google/generative-ai";
import type pg from "pg";
import { retrieve } from "../retrieval/retriever.js";

export const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "read_file",
    description: "Read the contents of a file from disk. Use for viewing source code or config files.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        path: {
          type: SchemaType.STRING,
          description: "File path (relative to project root or absolute)",
        },
      },
      required: ["path"],
    },
  },
  {
    name: "search_docs",
    description: "Search the ingested document chunks for relevant context. Use when you need up-to-date or detailed info from the knowledge base.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        query: {
          type: SchemaType.STRING,
          description: "Search query for semantic retrieval",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "get_current_date",
    description: "Get the current date and time. Use when the user asks for today's date or time.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {},
    },
  },
];

export type ToolContext = {
  pool: pg.Pool;
  genAI: GoogleGenerativeAI;
};

export async function runTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<object> {
  switch (name) {
    case "read_file": {
      const filePath = args.path as string;
      if (!filePath || typeof filePath !== "string") {
        return { error: "Missing or invalid path" };
      }
      const resolved = path.resolve(process.cwd(), filePath);
      try {
        const content = await readFile(resolved, "utf-8");
        return { content, path: resolved };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { error: message };
      }
    }
    case "search_docs": {
      const query = args.query as string;
      if (!query || typeof query !== "string") {
        return { error: "Missing or invalid query" };
      }
      const chunks = await retrieve(ctx.pool, ctx.genAI, query, 5);
      return {
        chunks: chunks.map((c) => ({ content: c.content, source: c.source, score: c.score })),
        summary: chunks.map((c) => c.content).join("\n---\n"),
      };
    }
    case "get_current_date": {
      const now = new Date();
      return {
        date: now.toISOString().slice(0, 10),
        iso: now.toISOString(),
        locale: now.toLocaleString(),
      };
    }
    default:
      return { error: `Unknown tool: ${name}` };
  }
}
