// Kucuk parca resmi: WebGL istemeden, derinlik tamponuyla cizer. Belirgin kenarlar ince cizgiyle gosterilir.
export function ciz({ positions: P, indices: I }, w = 320, h = 240, ss = 2) {
  const W = w * ss, H = h * ss, a = -0.62, b = 0.5, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), n = P.length / 3, X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
  // Z yukari; once dik eksende, sonra yatayda dondur
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], u = x * ca - y * sa, v = x * sa + y * ca; X[i] = u; Y[i] = z * cb + v * sb; Z[i] = -v * cb + z * sb; if (X[i] < x0) x0 = X[i]; if (X[i] > x1) x1 = X[i]; if (Y[i] < y0) y0 = Y[i]; if (Y[i] > y1) y1 = Y[i]; if (Z[i] < z0) z0 = Z[i]; if (Z[i] > z1) z1 = Z[i]; }
  const s = Math.min((W * 0.88) / (x1 - x0 || 1), (H * 0.86) / (y1 - y0 || 1)), ox = W / 2 - ((x0 + x1) / 2) * s, oy = H / 2 + ((y0 + y1) / 2) * s; for (let i = 0; i < n; i++) { X[i] = X[i] * s + ox; Y[i] = oy - Y[i] * s; Z[i] *= s; }
  const buf = new Float32Array(W * H).fill(-Infinity), col = new Float32Array(W * H), N = [];
  for (let t = 0; t < I.length; t += 3) {
    const i = I[t], j = I[t + 1], k = I[t + 2], ux = X[j] - X[i], uy = Y[j] - Y[i], uz = Z[j] - Z[i], vx = X[k] - X[i], vy = Y[k] - Y[i], vz = Z[k] - Z[i], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1; N.push([nx / l, ny / l, nz / l]);
    const area = ux * vy - uy * vx; if (Math.abs(area) < 1e-6) continue; const f = nz < 0 ? 1 : -1, lx = (nx / l) * -f, ly = (ny / l) * -f, lz = (nz / l) * -f, shade = 0.42 + 0.4 * Math.max(0, lx * -0.35 + ly * -0.75 + lz * 0.56) + 0.2 * Math.max(0, lz);
    const ax = Math.max(0, Math.floor(Math.min(X[i], X[j], X[k]))), bx = Math.min(W - 1, Math.ceil(Math.max(X[i], X[j], X[k]))), ay = Math.max(0, Math.floor(Math.min(Y[i], Y[j], Y[k]))), by = Math.min(H - 1, Math.ceil(Math.max(Y[i], Y[j], Y[k])));
    for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) { const px = x + 0.5 - X[i], py = y + 0.5 - Y[i], u = (px * vy - py * vx) / area, v = (ux * py - uy * px) / area; if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue; const z = Z[i] + u * uz + v * vz, o = y * W + x; if (z > buf[o]) { buf[o] = z; col[o] = shade; } }
  }
  // Kenarlar: ayni konumdaki koseler birlestirilir, iki yuzey arasinda belirgin aci varsa cizilir
  const key = new Map(), id = new Uint32Array(n), edges = new Map(); for (let i = 0; i < n; i++) { const k = `${Math.round(X[i] * 20)},${Math.round(Y[i] * 20)},${Math.round(Z[i] * 20)}`; if (!key.has(k)) key.set(k, i); id[i] = key.get(k); }
  for (let t = 0; t < I.length; t += 3) for (const [p, q] of [[0, 1], [1, 2], [2, 0]]) { const a = id[I[t + p]], b = id[I[t + q]]; if (a === b) continue; const k = a < b ? a * n + b : b * n + a, e = edges.get(k); if (e) e.push(t / 3); else edges.set(k, [t / 3]); }
  const line = new Float32Array(W * H);
  for (const [k, f] of edges) { if (f.length === 2) { const [p, q] = [N[f[0]], N[f[1]]]; if (Math.abs(p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) > 0.88) continue; } else if (f.length !== 1) continue; const a = Math.floor(k / n), b = k % n, len = Math.max(1, Math.ceil(Math.hypot(X[a] - X[b], Y[a] - Y[b]) * 1.5)); for (let m = 0; m <= len; m++) { const x = X[a] + ((X[b] - X[a]) * m) / len, y = Y[a] + ((Y[b] - Y[a]) * m) / len, z = Z[a] + ((Z[b] - Z[a]) * m) / len; for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) { const px = Math.floor(x + dx - 0.5), py = Math.floor(y + dy - 0.5); if (px < 0 || py < 0 || px >= W || py >= H) continue; const o = py * W + px; if (z > buf[o] - 2.5 * ss) line[o] = 1; } } }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let r = 0, g = 0, bl = 0, al = 0; for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const o = (y * ss + j) * W + x * ss + i, on = buf[o] > -Infinity, ln = line[o]; if (!on && !ln) continue; const c = ln ? [40, 48, 52] : [203 * col[o] + 24, 208 * col[o] + 26, 211 * col[o] + 27]; r += c[0]; g += c[1]; bl += c[2]; al++; } const o = (y * w + x) * 4; if (al) { out[o] = r / al; out[o + 1] = g / al; out[o + 2] = bl / al; out[o + 3] = (al / (ss * ss)) * 255; } }
  return out;
}
/** Ag dosyasi: AG01, kose sayisi, ucgen sayisi, konumlar (float32), dizinler (uint32) */
export function agYaz({ positions, indices }) { const v = positions.length / 3, t = indices.length / 3, b = new ArrayBuffer(12 + v * 12 + t * 12), d = new DataView(b); [65, 71, 48, 49].forEach((c, i) => d.setUint8(i, c)); d.setUint32(4, v, true); d.setUint32(8, t, true); new Float32Array(b, 12, v * 3).set(positions); new Uint32Array(b, 12 + v * 12, t * 3).set(indices); return new Uint8Array(b); }
export function agOku(buf) { const d = new DataView(buf), v = d.getUint32(4, true), t = d.getUint32(8, true); if (d.getUint32(0, false) !== 0x41473031 || buf.byteLength !== 12 + v * 12 + t * 12) throw new Error('3B görünüm dosyası bozuk'); return { positions: new Float32Array(buf, 12, v * 3), indices: new Uint32Array(buf, 12 + v * 12, t * 3) }; }
