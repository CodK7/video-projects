// Tiny CLI parser shared by the studio tools.
// Positionals land in `_`; `--key value`, `--key=value` and bare `--flag` are supported.
// Keys are camelCased (`--keep-frames` -> keepFrames). `--no-x` sets x = false.

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

export function parseArgs(argv, { flags = [] } = {}) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    let [k, v] = a.slice(2).split(/=(.*)/s, 2);
    if (v === undefined && k.startsWith('no-')) { out[camel(k.slice(3))] = false; continue; }
    if (v === undefined) {
      const next = argv[i + 1];
      if (flags.includes(k) || next === undefined || next.startsWith('--')) v = true;
      else v = argv[++i];
    }
    out[camel(k)] = v;
  }
  return out;
}

export const num = (v, d) => (v === undefined || v === true ? d : Number(v));

export function die(msg, code = 1) {
  process.stderr.write(`\n${msg}\n`);
  process.exit(code);
}
