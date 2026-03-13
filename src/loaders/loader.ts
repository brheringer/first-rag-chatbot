import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const pdfParse = require("pdf-parse") as (buf: Buffer) => Promise<{ text: string; numpages: number }>;

export interface LoadedDocument {
  content: string;
  source: string;
}

const CODE_FUNCTION = /^export\s+async\s+function\s+\w+/m;
const CODE_CLASS = /^export\s+class\s+\w+/m;
const CODE_ARROW = /^const\s+\w+\s*=\s*async\s+\(/m;
const CODE_INTERFACE = /^interface\s+\w+/m;
const CODE_TYPE = /^type\s+\w+\s*=/m;
const CODE_BOUNDARY = new RegExp(
  [CODE_FUNCTION, CODE_CLASS, CODE_ARROW, CODE_INTERFACE, CODE_TYPE]
    .map((r) => r.source)
    .join("|"),
  "m"
);

/**
 * Load .md or .txt: split by headings (## ) or paragraphs (double newline).
 */
async function loadMarkdownOrText(filePath: string, raw: string): Promise<LoadedDocument[]> {
  const source = path.basename(filePath);
  const byHeading = raw.split(/(?=^##\s)/m).filter((s) => s.trim());
  if (byHeading.length > 1) {
    return byHeading.map((content) => ({ content: content.trim(), source }));
  }
  const byParagraph = raw.split(/\n\n+/).filter((s) => s.trim());
  if (byParagraph.length > 1) {
    return byParagraph.map((content) => ({ content, source }));
  }
  return [{ content: raw.trim(), source }];
}

/**
 * Load .pdf using pdf-parse; one chunk per page for large docs.
 */
async function loadPdf(filePath: string): Promise<LoadedDocument[]> {
  const buf = await readFile(filePath);
  const { text, numpages } = await pdfParse(buf);
  const source = path.basename(filePath);
  if (numpages <= 1 || !text.trim()) {
    return [{ content: text.trim() || "(no text)", source }];
  }
  const pageSize = Math.ceil(text.length / numpages);
  const chunks: LoadedDocument[] = [];
  for (let i = 0; i < text.length; i += pageSize) {
    const content = text.slice(i, i + pageSize).trim();
    if (content) chunks.push({ content, source });
  }
  return chunks.length ? chunks : [{ content: text.trim() || "(no text)", source }];
}

/**
 * Load .ts or .js: split by function/class/const arrow/interface/type.
 */
async function loadCode(filePath: string, raw: string): Promise<LoadedDocument[]> {
  const source = path.basename(filePath);
  const segments: string[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  const re = new RegExp(CODE_BOUNDARY.source, "gm");
  while ((m = re.exec(raw)) !== null) {
    if (m.index > lastIndex) {
      const preamble = raw.slice(lastIndex, m.index).trim();
      if (preamble) segments.push(preamble);
    }
    lastIndex = m.index;
  }
  if (lastIndex < raw.length) {
    const tail = raw.slice(lastIndex).trim();
    if (tail) segments.push(tail);
  }
  if (segments.length === 0) return [{ content: raw.trim(), source }];
  return segments.map((content) => ({ content, source }));
}

export async function loadDocument(filePath: string): Promise<LoadedDocument[]> {
  const ext = path.extname(filePath).toLowerCase();
  const fullPath = path.resolve(filePath);

  if (ext === ".pdf") {
    return loadPdf(fullPath);
  }

  const raw = await readFile(fullPath, "utf-8");

  if (ext === ".md" || ext === ".txt") {
    return loadMarkdownOrText(fullPath, raw);
  }

  if ([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"].includes(ext)) {
    return loadCode(fullPath, raw);
  }

  return [{ content: raw.trim(), source: path.basename(filePath) }];
}

export async function loadDocumentsFromDir(dirPath: string): Promise<LoadedDocument[]> {
  const { readdir } = await import("node:fs/promises");
  const resolved = path.resolve(dirPath);
  const entries = await readdir(resolved, { withFileTypes: true });
  const all: LoadedDocument[] = [];
  const allowedExt = new Set([".md", ".txt", ".pdf", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
  for (const e of entries) {
    const full = path.join(resolved, e.name);
    if (e.isDirectory()) {
      const sub = await loadDocumentsFromDir(full);
      all.push(...sub);
    } else if (e.isFile() && allowedExt.has(path.extname(e.name).toLowerCase())) {
      try {
        const docs = await loadDocument(full);
        all.push(...docs);
      } catch (err) {
        console.warn(`Skipping ${full}:`, err);
      }
    }
  }
  return all;
}
