#!/usr/bin/env node
// tools/serve.mjs: preview films in a browser (with audio, scrubbing, beat markers).
//
//   node tools/serve.mjs [--port 5173]
//
// Opens nothing by itself; prints a URL per film. In the page: Space play/pause, arrows step a frame,
// Shift+arrows step a beat, Home rewinds, L toggles loop, click the bar to scrub.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, num } from './lib/args.mjs';
import { startServer } from './lib/server.mjs';
import { ROOT } from './lib/proc.mjs';

const args = parseArgs(process.argv.slice(2));
const server = await startServer(ROOT, { port: num(args.port, 5173) });
const films = fs.existsSync(path.join(ROOT, 'films'))
  ? fs.readdirSync(path.join(ROOT, 'films')).filter((d) => fs.existsSync(path.join(ROOT, 'films', d, 'index.html')))
  : [];
console.log(`serving ${ROOT}`);
for (const f of films) console.log(`  ${server.origin}/films/${encodeURIComponent(f)}/`);
console.log('Ctrl+C to stop');
