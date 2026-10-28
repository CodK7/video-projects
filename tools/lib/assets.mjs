// Helpers for tools/capture.mjs: full-size URL recovery, file-type sniffing, image dimensions.

// Query parameters that only resize/re-encode an image. Stripping them asks the CDN for the original.
const RESIZE_PARAMS = new Set([
  'w', 'h', 'width', 'height', 'resize', 'fit', 'crop', 'q', 'quality', 'auto', 'dpr', 'fm', 'size', 'sz',
  'maxwidth', 'maxheight', 'max-w', 'max-h', 'imwidth', 'imheight', 'scale-down-to', 'tr', 'ixlib', 'cs', 'ch',
  'rect', 'trim', 'blur', 'sharp', 'mode', 'scale', 'thumbnail', 'thumb', 'resize_w', 'resize_h', 'x-oss-process',
  'imageview2', 'imagemogr2', 'width_px', 'pad', 'bg', 'ar', 'aspect_ratio',
]);

const uniq = (a) => [...new Set(a.filter(Boolean))];

// Candidate URLs for the full-size original, best first; the raw URL is always last as a fallback.
export function originalCandidates(raw) {
  let u;
  try { u = new URL(raw); } catch { return [raw]; }
  if (!/^https?:$/.test(u.protocol)) return [raw];

  // Image optimizer proxies: unwrap to the source image.
  if (/\/_next\/image\/?$|\/_vercel\/image\/?$|\/_image\/?$/.test(u.pathname) && (u.searchParams.get('url') || u.searchParams.get('href'))) {
    const inner = new URL(u.searchParams.get('url') || u.searchParams.get('href'), u.origin).href;
    return uniq([...originalCandidates(inner), raw]);
  }
  let m = u.pathname.match(/^\/_ipx\/[^/]+\/(.+)$/);
  if (m) return uniq([...originalCandidates(/^https?:/.test(m[1]) ? m[1] : `${u.origin}/${m[1]}`), raw]);
  m = u.pathname.match(/^\/cdn-cgi\/image\/[^/]+\/(.+)$/);
  if (m) return uniq([...originalCandidates(/^https?:/.test(m[1]) ? m[1] : `${u.origin}/${m[1]}`), raw]);

  const out = [];
  const v = new URL(u.href);
  const host = v.hostname;

  // Host-specific path rewrites
  if (/res\.cloudinary\.com$/.test(host) || /\/image\/upload\//.test(v.pathname)) {
    // /<cloud>/image/upload/<transform>/<transform>/v123/id.jpg  ->  /<cloud>/image/upload/v123/id.jpg
    v.pathname = v.pathname.replace(/(\/(?:image|video)\/upload\/)((?:[^/]*[_,:][^/]*\/)+)(?=v\d+\/|[^/]+$)/, '$1');
  }
  if (/wixstatic\.com$/.test(host)) v.pathname = v.pathname.replace(/^(\/media\/[^/]+\.\w+)\/v1\/.*$/, '$1');
  if (/googleusercontent\.com$|ggpht\.com$/.test(host)) v.pathname = v.pathname.replace(/=[\w-]+$/, '=s0');
  if (/miro\.medium\.com$/.test(host)) v.pathname = v.pathname.replace(/\/v2\/resize:[^/]+\//, '/v2/');
  if (/pbs\.twimg\.com$/.test(host) && v.searchParams.has('name')) v.searchParams.set('name', 'orig');
  if (/squarespace-cdn\.com$/.test(host)) v.searchParams.delete('format');

  // Filename size suffixes
  const file = v.pathname;
  v.pathname = file
    .replace(/_(?:\d+x\d*|x\d+|pico|icon|thumb|small|compact|medium|large|grande|master|\d+x\d+_crop_\w+)(?:_crop_\w+)?(?:@\dx)?(\.\w{3,4})$/i, '$1') // Shopify
    .replace(/-\d{2,5}x\d{2,5}(\.\w{3,4})$/i, '$1') // WordPress -300x200
    .replace(/-p-\d{3,4}(\.\w{3,4})$/i, '$1');      // Webflow responsive -p-800

  // Resize query params
  for (const k of [...v.searchParams.keys()]) if (RESIZE_PARAMS.has(k.toLowerCase())) v.searchParams.delete(k);
  if (v.searchParams.get('format') && /^\d+w$/.test(v.searchParams.get('format'))) v.searchParams.delete('format');

  out.push(v.href);
  // WordPress big-image "-scaled" copies: the unscaled original sometimes exists too
  if (/-scaled\.\w{3,4}$/i.test(v.pathname)) {
    const w = new URL(v.href); w.pathname = w.pathname.replace(/-scaled(\.\w{3,4})$/i, '$1'); out.unshift(w.href);
  }
  out.push(raw);
  return uniq(out);
}

// Pick the widest candidate from a srcset string.
export function largestFromSrcset(srcset, base) {
  if (!srcset) return null;
  let best = null, bestW = -1;
  for (const part of srcset.split(/,\s+(?=\S)/)) {
    const [url, d] = part.trim().split(/\s+/);
    if (!url) continue;
    const w = d ? parseFloat(d) * (d.endsWith('x') ? 1000 : 1) : 0;
    if (w > bestW) { bestW = w; best = url; }
  }
  try { return best ? new URL(best, base).href : null; } catch { return null; }
}

// Identify a downloaded file from its bytes (content-type headers lie, extensions lie more).
export function sniff(buf, contentType = '', url = '') {
  const s = (a, b) => buf.toString('latin1', a, b);
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && s(1, 4) === 'PNG') return { ext: 'png', kind: 'image' };
  if (buf[0] === 0xff && buf[1] === 0xd8) return { ext: 'jpg', kind: 'image' };
  if (s(0, 4) === 'GIF8') return { ext: 'gif', kind: 'image' };
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP') return { ext: 'webp', kind: 'image' };
  if (s(0, 2) === 'BM') return { ext: 'bmp', kind: 'image' };
  if (buf.readUInt32BE(0) === 0x00000100) return { ext: 'ico', kind: 'image' };
  if (s(4, 8) === 'ftyp') {
    const brand = s(8, 12);
    if (/avif|avis/.test(brand)) return { ext: 'avif', kind: 'image' };
    if (/heic|heix|mif1|msf1/.test(brand)) return { ext: 'heic', kind: 'image' };
    if (brand === 'qt  ') return { ext: 'mov', kind: 'video' };
    return { ext: /audio/.test(contentType) || /\.m4a(\?|$)/.test(url) ? 'm4a' : 'mp4', kind: /audio/.test(contentType) ? 'audio' : 'video' };
  }
  if (buf.readUInt32BE(0) === 0x1a45dfa3) return { ext: 'webm', kind: 'video' };
  if (s(0, 4) === 'wOF2') return { ext: 'woff2', kind: 'font' };
  if (s(0, 4) === 'wOFF') return { ext: 'woff', kind: 'font' };
  if (s(0, 4) === 'OTTO') return { ext: 'otf', kind: 'font' };
  if (buf.readUInt32BE(0) === 0x00010000 || s(0, 4) === 'true') return { ext: 'ttf', kind: 'font' };
  if (s(0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return { ext: 'mp3', kind: 'audio' };
  const head = buf.toString('utf8', 0, Math.min(buf.length, 1024)).replace(/^﻿/, '').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head) || (/image\/svg/.test(contentType) && /<svg/i.test(head))) {
    return { ext: 'svg', kind: 'image' };
  }
  return null; // HTML error pages, JSON, etc.
}

function svgSize(text) {
  const tag = (text.match(/<svg[^>]*>/i) || [''])[0];
  const num = (name) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*["']?\\s*([\\d.]+)(px)?\\s*["'\\s>]`, 'i')); return m ? parseFloat(m[1]) : null; };
  let w = num('width'), h = num('height');
  const vb = tag.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if ((!w || !h) && vb) { w = w || parseFloat(vb[1]); h = h || parseFloat(vb[2]); }
  return w && h ? { width: Math.round(w), height: Math.round(h) } : {};
}

// Pixel dimensions from the file header. Videos are measured with ffprobe by the caller.
export function imageSize(buf, ext) {
  try {
    switch (ext) {
      case 'png': return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
      case 'gif': return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
      case 'bmp': return { width: buf.readInt32LE(18), height: Math.abs(buf.readInt32LE(22)) };
      case 'ico': {
        let best = { width: 0, height: 0 };
        for (let i = 0, n = buf.readUInt16LE(4); i < n; i++) {
          const w = buf[6 + 16 * i] || 256, h = buf[7 + 16 * i] || 256;
          if (w * h > best.width * best.height) best = { width: w, height: h };
        }
        return best;
      }
      case 'webp': {
        const c = buf.toString('latin1', 12, 16);
        if (c === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
        if (c === 'VP8L') { const b = buf.readUInt32LE(21); return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
        if (c === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
        return {};
      }
      case 'jpg': {
        let o = 2;
        while (o < buf.length - 9) {
          if (buf[o] !== 0xff) { o++; continue; }
          const m = buf[o + 1];
          if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { height: buf.readUInt16BE(o + 5), width: buf.readUInt16BE(o + 7) };
          if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { o += 2; continue; }
          o += 2 + buf.readUInt16BE(o + 2);
        }
        return {};
      }
      case 'avif': case 'heic': {
        let best = {}, i = -1;
        while ((i = buf.indexOf('ispe', i + 1, 'latin1')) !== -1 && i + 16 <= buf.length) {
          const w = buf.readUInt32BE(i + 8), h = buf.readUInt32BE(i + 12);
          if (!best.width || w * h > best.width * best.height) best = { width: w, height: h };
        }
        return best;
      }
      case 'svg': return svgSize(buf.toString('utf8', 0, Math.min(buf.length, 4096)));
      default: return {};
    }
  } catch { return {}; }
}

export function slug(s, max = 48) {
  // Letters/digits of any script survive (Arabic file names stay readable); everything else becomes '-'.
  return String(s).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, max) || 'file';
}
