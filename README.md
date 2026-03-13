# RAG Chatbot → MCP Server

TypeScript RAG chatbot over your documents, with tool calling and an MCP server for Cursor.

This is just a learning/curiosity code.

## Quick start

1. **Install and env**
   ```bash
   npm install
   cp .env.example .env
   ```
   Set `GOOGLE_API_KEY` and `DATABASE_URL` in `.env`.

2. **Postgres + pgvector**
   ```bash
   docker compose up -d
   npm run migrate
   ```

3. **Ingest documents**
   Put `.md`, `.txt`, `.pdf`, or code files in `docs/`, then:
   ```bash
   npm run ingest
   ```

4. **CLI chat (RAG + tools)**
   ```bash
   npm run chat
   ```

5. **MCP server for Cursor**  (NOT TESTED)
   See [docs/MCP_CURSOR_SETUP.md](docs/MCP_CURSOR_SETUP.md).

## Scripts

| Script       | Description                          |
|-------------|--------------------------------------|
| `npm run migrate` | Create pgvector schema              |
| `npm run ingest`  | Chunk, embed, and ingest from `docs/` |
| `npm run chat`    | CLI RAG chat with tools             |
| `npm run mcp`     | Run MCP server (stdio, for Cursor)  |

## Project layout

- `src/loaders/` — document loaders (MD, PDF, TXT, code)
- `src/embeddings/` — chunking, embedding, pgvector insert
- `src/retrieval/` — query embedding and top-K retrieval
- `src/tools/` — tool definitions and handlers
- `src/chat/` — CLI chat loop with RAG + ReAct tools
- `src/mcp/` — MCP server (search_docs, read_file, get_current_date, docs://list)
- `scripts/` — migrate, ingest

## Tech stack

- **LLM**: Google Gemini (`gemini-2.5-flash-lite`)
- **Embeddings**: Google `gemini-embedding-001` (768 dims via outputDimensionality)
- **Vector DB**: PostgreSQL + pgvector
- **MCP**: `@modelcontextprotocol/sdk` (stdio transport)
