// URL helpers for capture.mjs: turn thumbnail/resized asset URLs into the
// full-size original, most-stripped first. The downloader tries each in order
// and falls back to the URL as found, so a wrong guess only costs a request.

// Query params that only resize/re-encode (imgix, Contentful, Sanity, Shopify,
// Squarespace, Jetpack/Photon, ImageKit, Akamai, Storyblok, Prismic, …).
const SIZE_PARAMS = new Set([
  'w', 'h', 'width', 'height', 'resize', 'fit', 'crop', 'quality', 'q', 'auto', 'fm', 'format', 'dpr',
  'size', 'sz', 'max-w', 'max-h', 'maxwidth', 'maxheight', 'mw', 'mh', 'scale', 'rect', 'ar', 'cs',
  'tr', 'imwidth', 'imheight', 'impolicy', 'output-quality', 'strip', 'ssl', 'fit-in', 'trim', 'blur',
  'sharp', 'bg', 'pad', 'downsize', 'sat', 'compress', 'lossless',
]);

// Path suffixes that mark a resized variant, applied to the file name before its extension.
const PATH_RULES = [
  [/-\d{2,5}x\d{2,5}(?=\.[a-z0-9]+$)/i, ''],                                  // WordPress  photo-300x200.jpg
  [/-scaled(?=\.[a-z0-9]+$)/i, ''],                                           // WordPress  photo-scaled.jpg
  [/_(?:\d{1,5}x\d{0,5}|x\d{1,5})(?:_crop_[a-z]+)?(?:@\dx)?(?=\.[a-z0-9]+$)/i, ''], // Shopify _800x.jpg _800x600@2x.jpg _x800.jpg
  [/_(?:pico|icon|thumb|small|compact|medium|large|grande|1024x1024|2048x2048)(?=\.[a-z0-9]+$)/i, ''], // Shopify named sizes
  [/-p-\d{2,5}(?=\.[a-z0-9]+$)/i, ''],                                        // Webflow    image-p-800.jpeg
  [/\.(?:\d{2,5}x\d{2,5}|thumb|thumbnail)(?=\.[a-z0-9]+$)/i, ''],              // misc       img.800x600.jpg
];

export function fullSizeCandidates(raw) {
  let u;
  try { u = new URL(raw); } catch { return [raw]; }
  if (!/^https?:$/.test(u.protocol)) return [raw];
  const out = [];
  const add = (x) => { const s = typeof x === 'string' ? x : x.href; if (!out.includes(s)) out.push(s); };

  // Image optimizers that wrap the original: Next.js, Vercel, Nuxt/ipx, Netlify, Gatsby.
  const inner = u.searchParams.get('url') || u.searchParams.get('src') || u.searchParams.get('image');
  if (inner && /\/(_next\/image|_vercel\/image|_ipx|\.netlify\/images|_image)\b/.test(u.pathname)) {
    try {
      for (const c of fullSizeCandidates(new URL(inner, u.origin).href)) add(c);
    } catch { /* not a URL */ }
    add(raw);
    return out;
  }
  const ipx = /^\/_ipx\/[^/]+(\/.+)$/.exec(u.pathname); // /_ipx/w_800&f_webp/images/a.jpg
  if (ipx) { add(new URL(ipx[1], u.origin)); add(raw); return out; }

  let path = u.pathname;
  // Cloudinary: /image/upload/<transform>/<transform>/v123/name.jpg → drop transform segments.
  path = path.replace(/(\/(?:image|video)\/(?:upload|fetch|private|authenticated)\/)((?:[a-z]{1,3}_[^/]+\/)+)/, '$1');
  // Wix: /media/<id>.jpg/v1/fill/w_800,h_600/<id>.jpg → /media/<id>.jpg
  path = path.replace(/^(\/media\/[^/]+\.[a-z0-9]+)\/v1\/.*$/i, '$1');
  // Thumbor-style /unsafe/800x600/filters:…/ prefix
  path = path.replace(/^\/unsafe\/(?:fit-in\/)?(?:\d+x\d+\/)?(?:filters:[^/]+\/)?/, '/');
  let file = path;
  for (const [re, rep] of PATH_RULES) file = file.replace(re, rep);

  const strippedQuery = new URL(u.href);
  for (const k of [...strippedQuery.searchParams.keys()]) {
    if (SIZE_PARAMS.has(k.toLowerCase())) strippedQuery.searchParams.delete(k);
  }

  const a = new URL(strippedQuery.href); a.pathname = file;
  add(a);
  const b = new URL(u.href); b.pathname = file;
  add(b);
  add(strippedQuery);
  add(raw);
  return out;
}

// Largest candidate from a srcset string ("a.jpg 400w, b.jpg 800w" or "1x, 2x").
export function largestFromSrcset(srcset, base) {
  if (!srcset) return null;
  let best = null, bestScore = -1;
  for (const { url, desc } of parseSrcset(srcset)) {
    const m = /^([\d.]+)([wx])$/.exec(desc || '1x');
    const score = m ? Number(m[1]) * (m[2] === 'x' ? 1000 : 1) : 1;
    if (score > bestScore) { bestScore = score; best = url; }
  }
  try { return best ? new URL(best, base).href : null; } catch { return null; }
}

// HTML-spec tokenizer: a URL runs to whitespace (so commas inside URLs survive,
// e.g. Cloudinary's w_800,h_600), then descriptors run to the next comma.
function parseSrcset(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /[\s,]/.test(s[i])) i++;
    if (i >= s.length) break;
    let j = i;
    while (j < s.length && !/\s/.test(s[j])) j++;
    let url = s.slice(i, j);
    let desc = '';
    i = j;
    if (/,$/.test(url)) url = url.replace(/,+$/, '');
    else while (i < s.length && s[i] !== ',') desc += s[i++];
    out.push({ url, desc: desc.trim() });
  }
  return out;
}

export function absolute(url, base) {
  if (!url) return null;
  url = url.trim().replace(/^['"]|['"]$/g, '');
  if (!url || url.startsWith('about:') || url.startsWith('javascript:')) return null;
  try { return new URL(url, base).href; } catch { return null; }
}

// url(...) references inside CSS text.
export function cssUrls(text) {
  const out = [];
  const re = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
  let m;
  while ((m = re.exec(text))) out.push(m[2]);
  return out;
}

export const SOCIAL_HOSTS = /(^|\.)(instagram\.com|facebook\.com|fb\.watch|fb\.com|tiktok\.com|youtube\.com|youtu\.be)$/i;
