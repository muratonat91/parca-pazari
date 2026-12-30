// Excel (.xlsx) ve CSV okuma: ek paket gerekmez. Acilan veri sinirlidir (zip bombasina karsi).
import { inflateRawSync } from 'node:zlib';
import { Fail } from './lib.js';
const MAX = 40e6, xml = (s) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e) => (({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e.toLowerCase()] ?? String.fromCodePoint(Math.min(0x10ffff, /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))))));
function ac(buf) {
  let e = buf.length - 22; while (e >= 0 && e > buf.length - 66000 && buf.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0 || buf.readUInt32LE(e) !== 0x06054b50) throw new Fail('Excel dosyası okunamadı (.xlsx olmalı)');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16), total = 0; const out = {};
  for (let i = 0; i < n && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), a = buf.readUInt16LE(p + 28), b = buf.readUInt16LE(p + 30), c = buf.readUInt16LE(p + 32), at = buf.readUInt32LE(p + 42), name = buf.toString('utf8', p + 46, p + 46 + a); p += 46 + a + b + c;
    if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[\w.-]+\.xml)$/.test(name)) continue;
    const s = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28), raw = buf.subarray(s, s + size), data = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: MAX - total }); total += data.length; if (total >= MAX) throw new Fail('Excel dosyası çok büyük'); out[name] = data.toString('utf8');
  }
  return out;
}
const metin = (s) => [...s.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => xml(m[1])).join('');
const kolon = (r) => { let n = 0; for (const c of /^[A-Z]+/.exec(r)[0]) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
const tarih = (n) => new Date(Math.round((n - 25569) * 864e5)).toISOString().slice(0, 10);
function xlsx(buf) {
  let z; try { z = ac(buf); } catch (e) { if (e instanceof Fail) throw e; throw new Fail('Excel dosyası bozuk veya çok büyük'); }
  const strings = [...(z['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => metin(m[1])), st = z['xl/styles.xml'] || '';
  const ozel = new Set([...st.matchAll(/<numFmt\s[^>]*?numFmtId="(\d+)"[^>]*?formatCode="([^"]*)"/g)].filter((m) => /[dy]/i.test(m[2].replace(/\[[^\]]*\]|"[^"]*"|&quot;.*?&quot;/g, ''))).map((m) => Number(m[1])));
  const gun = [...(/<cellXfs[\s\S]*?<\/cellXfs>/.exec(st)?.[0] || '').matchAll(/<xf\s[^>]*?numFmtId="(\d+)"/g)].map((m) => { const n = Number(m[1]); return (n >= 14 && n <= 22) || ozel.has(n); });
  const rid = /<sheet\s[^>]*?r:id="([^"]+)"/.exec(z['xl/workbook.xml'] || '')?.[1], rel = [...(z['xl/_rels/workbook.xml.rels'] || '').matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${rid}"`)), target = /Target="\/?(?:xl\/)?([^"]+)"/.exec(rel || '')?.[1];
  const sheet = z[`xl/${target}`] || z['xl/worksheets/sheet1.xml']; if (!sheet) throw new Fail('Excel dosyasında sayfa bulunamadı');
  const rows = [];
  for (const m of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = []; for (const c of m[1].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const r = /\br="([A-Z]+\d+)"/.exec(c[1])?.[1], i = r ? kolon(r) : row.length, t = /\bt="(\w+)"/.exec(c[1])?.[1], s = Number(/\bs="(\d+)"/.exec(c[1])?.[1] || 0), v = /<v>([^<]*)<\/v>/.exec(c[2] || '')?.[1]; if (i > 100) continue;
      row[i] = t === 's' ? strings[Number(v)] ?? '' : t === 'inlineStr' ? metin(c[2] || '') : v === undefined ? '' : !t && gun[s] && Number(v) > 0 && Number(v) < 2e5 ? tarih(Number(v)) : !t || t === 'n' ? (Number.isFinite(Number(v)) ? String(Number(v)) : '') : xml(v);
    }
    rows.push(Array.from(row, (x) => String(x ?? '').trim())); if (rows.length > 20001) break;
  }
  return rows;
}
function csv(buf) {
  let t = buf.toString('utf8'); if (t.includes('\ufffd')) t = new TextDecoder('windows-1254').decode(buf); t = t.replace(/^\ufeff/, '');
  const ilk = t.slice(0, t.indexOf('\n') + 1 || undefined), ay = [';', '\t', ','].sort((a, b) => ilk.split(b).length - ilk.split(a).length)[0], rows = []; let row = [], x = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { x += '"'; i++; } else q = false; } else x += c; } else if (c === '"' && !x) q = true; else if (c === ay) { row.push(x.trim()); x = ''; } else if (c === '\n') { row.push(x.trim()); rows.push(row); row = []; x = ''; if (rows.length > 20001) break; } else if (c !== '\r') x += c; }
  if (x || row.length) { row.push(x.trim()); rows.push(row); } return rows;
}
export const tablo = (buf) => (buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50 ? xlsx(buf) : csv(buf)).filter((r) => r.some(Boolean));
