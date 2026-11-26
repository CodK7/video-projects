#!/usr/bin/env node
// node tools/serve.mjs [--port 8080]
// Serves the project root so films can be previewed live in a browser:
//   http://127.0.0.1:8080/films/<name>/          (Space play/pause, ←/→ frame step, ?t=1.5 to jump)
//   http://127.0.0.1:8080/films/<name>/?debug    shows t / frame / beat over the stage
import { startServer } from './lib/server.mjs';
import { parseArgs, num } from './lib/args.mjs';

const args = parseArgs(process.argv.slice(2));
const s = await startServer({ port: num(args.port, 8080), log: true });
console.log(`serving ${s.root}\n  ${s.origin}/films/_template/`);
