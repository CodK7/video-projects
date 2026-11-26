// Tiny CLI parser: positionals + --key value / --key=value / --flag / --no-flag.
export function parseArgs(argv, { booleans = [], aliases = {} } = {}) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--') || a === '--') { out._.push(a); continue; }
    let [key, val] = a.slice(2).split(/=(.*)/s, 2);
    key = aliases[key] || key;
    if (key.startsWith('no-') && val === undefined) { out[camel(key.slice(3))] = false; continue; }
    if (booleans.includes(key)) { out[camel(key)] = val === undefined ? true : val !== 'false'; continue; }
    if (val === undefined) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) { out[camel(key)] = true; continue; }
      val = next; i++;
    }
    out[camel(key)] = val;
  }
  return out;
}

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

export function num(v, fallback) {
  if (v === undefined || v === null || v === true) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`Expected a number, got "${v}"`);
  return n;
}

export function fail(msg, code = 1) {
  console.error(`error: ${msg}`);
  process.exit(code);
}
