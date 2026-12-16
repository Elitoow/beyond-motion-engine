#!/usr/bin/env node
/**
 * Static server for the portable edition.
 *
 * A server is required, not optional: the runtime is ES modules and fetches its banks,
 * and `file://` blocks both in every modern browser. Saying so beats shipping a page
 * that silently fails when opened by double-click.
 *
 * It serves exactly one directory, binds to loopback, and refuses any path that resolves
 * outside it.
 */

import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { join, extname, resolve, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Find the engine directory, wherever this script is run from.
 *
 * In the source tree the server sits in tools/portable/ and the engine is ../../portable.
 * Inside the delivered ZIP the layout is tests/serve_portable.js next to engine/, so the
 * same relative path points at nothing. Hardcoding one layout is how a server that worked
 * in development 404s on first run after extraction.
 */
function findEngineRoot() {
  const candidates = [
    join(HERE, "..", "..", "portable"),  // source tree: tools/portable/ -> portable/
    join(HERE, "..", "engine"),          // ZIP: tests/ -> engine/
    join(HERE, "engine"),                // ZIP variant: ./engine
    join(HERE, "..", "..", "engine"),    // tools/inside-zip/ -> engine/
    process.cwd(),                       // run from the engine directory itself
  ];
  for (const c of candidates) {
    try {
      if (statSync(join(c, "workbench.html")).isFile()) return resolve(c);
    } catch { /* try the next one */ }
  }
  return resolve(candidates[0]);
}

const ROOT = findEngineRoot();
const PORT = Number(process.argv[2] || 8700);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wav": "audio/wav",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

const server = createServer((req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";

    const file = resolve(join(ROOT, pathname));
    // Containment check: the resolved path must stay inside the served directory.
    if (file !== ROOT && !file.startsWith(ROOT + sep)) {
      res.writeHead(403).end("forbidden");
      return;
    }

    let target = file;
    try {
      if (statSync(target).isDirectory()) target = join(target, "index.html");
    } catch {
      res.writeHead(404).end("not found");
      return;
    }

    const st = statSync(target);
    res.writeHead(200, {
      "Content-Type": MIME[extname(target).toLowerCase()] || "application/octet-stream",
      "Content-Length": st.size,
      "Cache-Control": "no-store",
    });
    createReadStream(target).pipe(res);
  } catch (e) {
    res.writeHead(500).end(String(e.message));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`PAE Portable on http://127.0.0.1:${PORT}/workbench.html`);
  console.log(`serving ${ROOT}`);
});
