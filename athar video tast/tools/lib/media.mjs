// Media sniffing for capture.mjs: real file type from magic bytes, and pixel
// dimensions (header parsing for common formats, ffprobe for the rest + video).
import { execFileSync } from 'node:child_process';

export function sniff(buf, contentType = '', url = '') {
  const b = buf.subarray(0, 64);
  const ascii = b.toString('latin1');
  if (b[0] === 0x89 && ascii.startsWith('PNG', 1)) return { ext: 'png', kind: 'image' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', kind: 'image' };
  if (ascii.startsWith('GIF8')) return { ext: 'gif', kind: 'image' };
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return { ext: 'webp', kind: 'image' };
  if (ascii.slice(4, 8) === 'ftyp') {
    const brand = ascii.slice(8, 12);
    if (/avi[fs]/.test(brand)) return { ext: 'avif', kind: 'image' };
    if (/hei[cx]|mif1/.test(brand)) return { ext: 'heic', kind: 'image' };
    if (brand === 'qt  ') return { ext: 'mov', kind: 'video' };
    return { ext: 'mp4', kind: 'video' };
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { ext: 'webm', kind: 'video' };
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return { ext: 'ico', kind: 'image' };
  if (ascii.startsWith('BM')) return { ext: 'bmp', kind: 'image' };
  if (ascii.startsWith('wOF2')) return { ext: 'woff2', kind: 'font' };
  if (ascii.startsWith('wOFF')) return { ext: 'woff', kind: 'font' };
  if (ascii.startsWith('OTTO')) return { ext: 'otf', kind: 'font' };
  if ((b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0) || ascii.startsWith('true')) return { ext: 'ttf', kind: 'font' };
  const head = buf.subarray(0, 2048).toString('utf8').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head) || /image\/svg/.test(contentType)) {
    return { ext: 'svg', kind: 'image' };
  }
  if (/^\s*(<!doctype html|<html)/i.test(head)) return { ext: 'html', kind: 'html' };
  const m = /\.([a-z0-9]{2,5})(?:$|[?#])/i.exec(url);
  return { ext: m ? m[1].toLowerCase() : 'bin', kind: /^video\//.test(contentType) ? 'video' : /^image\//.test(contentType) ? 'image' : 'other' };
}

export function dimensions(buf, ext, file) {
  try {
    if (ext === 'png') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (ext === 'gif') return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    if (ext === 'bmp') return { width: buf.readInt32LE(18), height: Math.abs(buf.readInt32LE(22)) };
    if (ext === 'jpg') return jpegSize(buf);
    if (ext === 'webp') return webpSize(buf);
    if (ext === 'svg') return svgSize(buf.toString('utf8'));
  } catch { /* fall through to ffprobe */ }
  return file ? probe(file) : {};
}

function jpegSize(buf) {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return {};
}

function webpSize(buf) {
  const chunk = buf.toString('latin1', 12, 16);
  if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
  return {};
}

function svgSize(text) {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0] || '';
  const attr = (n) => new RegExp(`\\s${n}\\s*=\\s*["']([^"']+)["']`, 'i').exec(tag)?.[1];
  const px = (v) => (v && /^[\d.]+(px)?$/.test(v.trim()) ? Math.round(parseFloat(v)) : undefined);
  const vb = attr('viewBox')?.trim().split(/[\s,]+/).map(Number);
  const out = { width: px(attr('width')), height: px(attr('height')) };
  if (vb?.length === 4) {
    out.viewBox = vb.join(' ');
    out.width ??= Math.round(vb[2]);
    out.height ??= Math.round(vb[3]);
  }
  return out;
}

export function probe(file) {
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'stream=width,height,codec_name:format=duration', '-of', 'json', file], { stdio: ['ignore', 'pipe', 'ignore'] });
    const j = JSON.parse(out.toString());
    const s = j.streams?.[0] || {};
    const d = Number(j.format?.duration);
    return { width: s.width, height: s.height, codec: s.codec_name, ...(Number.isFinite(d) && d > 0.05 ? { duration: Math.round(d * 100) / 100 } : {}) };
  } catch {
    return {};
  }
}
