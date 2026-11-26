#!/usr/bin/env node
// tools/serve.mjs [port]  — serves the project root so films can be previewed in a browser.
// Open http://127.0.0.1:<port>/films/<name>/  (space = play/pause, ←/→ = step a frame, Home = restart).
// Films need http (ES modules + fetch of beats.json don't work from file://).
import { serve, ROOT } from './lib/studio.mjs';

const port = Number(process.argv[2] || 8787);
const s = await serve(ROOT, port);
console.log(`[serve] ${ROOT}\n[serve] ${s.base}/films/_template/   (Ctrl+C to stop)`);
