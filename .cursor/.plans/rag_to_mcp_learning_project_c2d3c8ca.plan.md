---
name: RAG to MCP Learning Project
overview: Build a TypeScript RAG chatbot over flexible document sources, add tool calling, wrap it as an MCP server, and connect it to Cursor — progressively learning each AI engineering concept hands-on.
todos:
  - id: setup
    content: "Phase 1: Initialize TypeScript project, install dependencies, configure tsconfig and .env"
    status: pending
  - id: loaders
    content: "Phase 2a: Build flexible document loaders for MD, PDF, TXT, and code files"
    status: pending
  - id: embed-ingest
    content: "Phase 2b: Implement chunking, embedding, and pgvector ingest script"
    status: pending
  - id: rag-chat
    content: "Phase 2c: Build CLI RAG chat loop with context retrieval and Gemini streaming"
    status: pending
  - id: tools
    content: "Phase 3: Add tool calling (read_file, search_docs, get_current_date) with ReAct loop"
    status: pending
  - id: mcp-server
    content: "Phase 4: Build MCP server exposing RAG retrieval and tools, connect to Cursor"
    status: pending
  - id: cursor-rules
    content: "Phase 5: Write .cursor/rules for the project with file patterns and conventions"
    status: pending
isProject: false
---

# RAG Chatbot → MCP Server (TypeScript)

## Architecture Overview

```mermaid
flowchart TD
    subgraph phase1 [Phase 1-2: RAG Chatbot]
        Docs[Your Docs\nMD / PDF / TXT / Code] --> Loader[Document Loader]
        Loader --> Chunker[Text Chunker]
        Chunker --> Embedder["Embedder\n(Google text-embedding-004)"]
        Embedder --> PgVector[("PostgreSQL\n+ pgvector")]
    end

    subgraph phase3 [Phase 3: Tool Calling]
        Tools["Tools\n(file reader, web fetch, calculator)"]
    end

    subgraph phase4 [Phase 4: MCP Server]
        MCPServer[MCP Server\n@modelcontextprotocol/sdk]
    end

    UserQuery[User Query] --> Embedder2["Embed Query"]
    Embedder2 --> PgVector
    PgVector -->|"Top-K chunks"| Context[Build Context]
    Context --> Gemini["Google Gemini\n(gemini-2.0-flash)"]
    Tools --> Gemini
    Gemini --> Answer[Answer]

    MCPServer --> PgVector
    MCPServer --> Tools
    CursorIDE[Cursor IDE] <-->|MCP Protocol| MCPServer
```



## Project Structure

```
ai-rag-mcp/
├── src/
│   ├── loaders/
│   │   └── loader.ts        # Flexible doc loaders (MD, PDF, TXT, code)
│   ├── embeddings/
│   │   └── embed.ts         # Chunk + embed docs into pgvector
│   ├── retrieval/
│   │   └── retriever.ts     # Query pgvector, return top-K chunks
│   ├── tools/
│   │   └── tools.ts         # Tool schemas + handlers
│   ├── chat/
│   │   └── chat.ts          # RAG chat loop (CLI)
│   └── mcp/
│       └── server.ts        # MCP server exposing RAG + tools
├── docs/                    # Drop your source documents here
├── .cursor/
│   └── rules/
│       └── project.mdc      # Cursor rules for this codebase
├── scripts/
│   └── ingest.ts            # One-time script to load docs into pgvector
│   └── migrate.ts           # Create the documents table with vector column
├── package.json
├── tsconfig.json
└── .env                     # GOOGLE_API_KEY, DATABASE_URL
```

## Tech Stack

- **Runtime**: Node.js + TypeScript (`tsx` for running TS directly)
- **LLM**: Google Gemini — `gemini-2.0-flash` for chat (lightweight, fast, low-latency option)
- **Embeddings**: Google `text-embedding-004` (768 dimensions) via Generative Language API
- **SDK**: `@google/generative-ai` for both chat and embeddings
- **Vector Store**: PostgreSQL + `pgvector` extension — `pg` (node-postgres) + `pgvector` npm package
- **Database**: Docker Compose running `pgvector/pgvector:pg16` image
- **PDF parsing**: `pdf-parse`
- **MCP Server**: `@modelcontextprotocol/sdk`
- No LangChain — raw implementations so you learn the internals

---

## Phase 1: Project Setup

- Init TypeScript project with `tsx`, configure `tsconfig.json` with `moduleResolution: bundler`
- Install: `@google/generative-ai`, `pg`, `pgvector`, `pdf-parse`, `@modelcontextprotocol/sdk`, `dotenv`
- Install dev deps: `@types/pg`
- Set `GOOGLE_API_KEY` (from [Google AI Studio](https://aistudio.google.com/apikey)) and `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/ragdb` in `.env`
- Add `docker-compose.yml` to spin up Postgres with pgvector:

```yaml
services:
  db:
    image: pgvector/pgvector:pg16
    environment:
      POSTGRES_DB: ragdb
      POSTGRES_PASSWORD: postgres
    ports:
      - "5432:5432"
```

- Run `scripts/migrate.ts` to bootstrap the schema:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE documents (
  id        SERIAL PRIMARY KEY,
  source    TEXT,
  chunk_idx INT,
  content   TEXT,
  embedding vector(768)
);
CREATE INDEX ON documents USING hnsw (embedding vector_cosine_ops);
```

The HNSW index is a key concept — it's what makes ANN (approximate nearest neighbor) search fast at scale.

## Phase 2: Document Loading, Chunking & RAG Chat

`**src/loaders/loader.ts`** — Swap-friendly loaders:

- `.md` / `.txt`: read and split by headings or paragraphs
- `.pdf`: use `pdf-parse`
- `.ts` / `.js`: split by functions/classes (teaches semantic chunking vs fixed-size)

`**src/embeddings/embed.ts`** — Core concepts practiced here:

- Fixed-size chunking with overlap (e.g. 512 tokens, 64 overlap)
- Use `@google/generative-ai` embedding model (`text-embedding-004`) in batches
- INSERT rows into the `documents` table using parameterized SQL (embedding dim 768)

`**scripts/ingest.ts`** — CLI script: `npx tsx scripts/ingest.ts ./docs`

`**src/retrieval/retriever.ts`**:

- Embed the user query, run cosine similarity SQL, return top-K chunks with scores:

```sql
SELECT content, source, 1 - (embedding <=> $1) AS score
FROM documents
ORDER BY embedding <=> $1
LIMIT $2;
```

- Teaches: the `<=>` cosine distance operator, why pgvector is production-grade unlike in-memory stores

`**src/chat/chat.ts`** — CLI chat loop:

- Retrieve top-5 chunks → build system instruction + context → stream response from Gemini (`gemini-2.0-flash`)
- Teaches: context window construction, why chunk quality matters

## Phase 3: Tool Calling

`**src/tools/tools.ts`** — Define 2-3 tools as OpenAI function schemas:

- `read_file(path)` — read a file from disk
- `search_docs(query)` — trigger a fresh RAG retrieval mid-conversation
- `get_current_date()` — simple stateless tool (easy to test)

Integrate into `chat.ts`:

- Pass `toolDeclarations` (Gemini format) to the model and enable `generateContent` with tool config
- Handle `functionCalls` in the response, run handlers, call `model.generateContent` with `functionResponses`
- Teaches: the ReAct loop, tool result context injection (Gemini uses a similar request/response pattern)

## Phase 4: MCP Server

`**src/mcp/server.ts`** — Expose the RAG + tools over MCP:

```typescript
// Skeleton structure
const server = new McpServer({ name: "rag-docs", version: "1.0.0" });

server.tool("search_docs", { query: z.string() }, async ({ query }) => {
  const chunks = await retrieve(query);
  return { content: [{ type: "text", text: chunks.join("\n---\n") }] };
});

server.resource("docs://list", async () => { /* list ingested docs */ });
```

- Register the server in Cursor's MCP settings (`~/.cursor/mcp.json`)
- Test by asking Cursor `@rag-docs` questions about your ingested documents

## Phase 5: Cursor Rules

`**.cursor/rules/project.mdc**`:

- File patterns to auto-attach relevant context (e.g. always include `src/tools/tools.ts` when editing chat logic)
- Project conventions (TypeScript strict mode, error handling patterns)
- Remind Cursor which MCP tools are available and when to use them

---

## Key Learning Outcomes Per Phase

- **Phase 2**: chunking tradeoffs, embedding batching, context window construction
- **Phase 3**: tool schema design, result injection, multi-turn tool loops
- **Phase 4**: MCP resource vs tool distinction, stdio transport, connecting to a host (Cursor)
- **Phase 5**: how Cursor uses rules to shape context — same concept as your own system prompts

