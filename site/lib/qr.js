// Minimal QR code generator (byte mode, error correction M or H, versions 1-6). No dependencies.
// Follows the QR spec (ISO/IEC 18004); structure after Project Nayuki's reference implementation.
// qrSvg(text) -> an <svg> string with a 4-module quiet zone.

// Per level, by version 1-6: ECC codewords per block, number of blocks, and the level's format bits.
const LEVELS = {
  M: { ecc: [0, 10, 16, 26, 18, 24, 16], blocks: [0, 1, 1, 1, 2, 2, 4], bits: 0 },
  H: { ecc: [0, 17, 28, 22, 16, 22, 28], blocks: [0, 1, 1, 2, 4, 4, 4], bits: 2 }, // survives ~30% damage: room for a logo
};
let ECC, BLOCKS;

function mul(x, y) { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; }
function rsDivisor(deg) {
  const r = new Array(deg).fill(0); r[deg - 1] = 1; let root = 1;
  for (let i = 0; i < deg; i++) { for (let j = 0; j < deg; j++) { r[j] = mul(r[j], root); if (j + 1 < deg) r[j] ^= r[j + 1]; } root = mul(root, 2); }
  return r;
}
function rsRemainder(data, div) {
  const r = div.map(() => 0);
  for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= mul(c, f); }); }
  return r;
}
const rawModules = v => { let r = (16 * v + 128) * v + 64; if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; } return r; };
const dataCodewords = v => Math.floor(rawModules(v) / 8) - ECC[v] * BLOCKS[v];
const bit = (x, i) => ((x >>> i) & 1) !== 0;

export function qrMatrix(text, level = 'M') {
  const L = LEVELS[level]; ECC = L.ecc; BLOCKS = L.blocks;
  const bytes = Array.from(new TextEncoder().encode(text));
  let ver = 1;
  while (ver <= 6 && 4 + 8 + bytes.length * 8 > dataCodewords(ver) * 8) ver++;
  if (ver > 6) throw new Error('qr: text too long');
  // Data bits: byte mode, 8-bit length, payload, terminator, padding
  const bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach(b => put(b, 8));
  const cap = dataCodewords(ver) * 8;
  put(0, Math.min(4, cap - bits.length)); put(0, (8 - bits.length % 8) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  // Split into blocks, add error correction, interleave
  const nb = BLOCKS[ver], el = ECC[ver], raw = Math.floor(rawModules(ver) / 8), short = nb - raw % nb, shortLen = Math.floor(raw / nb);
  const div = rsDivisor(el), blocks = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const d = data.slice(k, k + shortLen - el + (i < short ? 0 : 1)); k += d.length;
    const e = rsRemainder(d, div); if (i < short) d.push(0);
    blocks.push(d.concat(e));
  }
  const cw = [];
  for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - el || j >= short) cw.push(b[i]); });

  const size = ver * 4 + 17, M = [], F = [];
  for (let y = 0; y < size; y++) { M.push(new Array(size).fill(false)); F.push(new Array(size).fill(false)); }
  const fn = (x, y, dark) => { M[y][x] = dark; F[y][x] = true; };
  for (let i = 0; i < size; i++) { fn(6, i, i % 2 === 0); fn(i, 6, i % 2 === 0); }                 // timing
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]])                                    // finders
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
      if (x >= 0 && x < size && y >= 0 && y < size) fn(x, y, d !== 2 && d !== 4);
    }
  if (ver >= 2) { // one alignment pattern for versions 2-6
    const p = size - 7;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) fn(p + dx, p + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const format = mask => {
    const d = (L.bits << 3) | mask; let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412;
    for (let i = 0; i <= 5; i++) fn(8, i, bit(b, i));
    fn(8, 7, bit(b, 6)); fn(8, 8, bit(b, 7)); fn(7, 8, bit(b, 8));
    for (let i = 9; i < 15; i++) fn(14 - i, 8, bit(b, i));
    for (let i = 0; i < 8; i++) fn(size - 1 - i, 8, bit(b, i));
    for (let i = 8; i < 15; i++) fn(8, size - 15 + i, bit(b, i));
    fn(8, size - 8, true);
  };
  format(0); // reserve the format areas before placing data
  for (let i = 0, right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
      if (!F[y][x] && i < cw.length * 8) { M[y][x] = bit(cw[i >>> 3], 7 - (i & 7)); i++; }
    }
  }
  const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
    (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0];
  const apply = m => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!F[y][x] && MASKS[m](x, y)) M[y][x] = !M[y][x]; };
  const penalty = () => { // runs, 2x2 blocks and dark/light balance (enough to pick a clean mask)
    let p = 0, dark = 0;
    for (let a = 0; a < 2; a++) for (let i = 0; i < size; i++) {
      let run = 1;
      for (let j = 1; j < size; j++) {
        const c = a ? M[j][i] : M[i][j], prev = a ? M[j - 1][i] : M[i][j - 1];
        if (c === prev) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;
      }
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (M[y][x]) dark++;
      if (x < size - 1 && y < size - 1 && M[y][x] === M[y][x + 1] && M[y][x] === M[y + 1][x] && M[y][x] === M[y + 1][x + 1]) p += 3;
    }
    return p + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
  };
  let best = 0, bestP = Infinity;
  for (let m = 0; m < 8; m++) { apply(m); format(m); const p = penalty(); if (p < bestP) { bestP = p; best = m; } apply(m); }
  apply(best); format(best);
  return M;
}

// Plain square modules.
export function qrSvg(text, dark = '#111', light = '#fff') {
  const M = qrMatrix(text), n = M.length, q = 4;
  let d = '';
  M.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x + q} ${y + q}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + q * 2} ${n + q * 2}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}

// Chickenfoot style: level H, modules as round pips, rounded finder eyes, and a chicken foot in the middle.
export function qrChickenSvg(text, { dark = '#1d2421', light = '#fff', accent = '#ff8a1f', dot = .48, logoSize = .26, showLogo = true, bare = false } = {}) {
  const M = qrMatrix(text, 'H'), n = M.length, q = bare ? 0 : 3, W = n + q * 2; // bare: no border, for a white tile
  const logo = Math.round(n * logoSize) | 1, l0 = (n - logo) / 2; // odd size, centred; ~7% of the area
  const inFinder = (x, y) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  const inLogo = (x, y) => showLogo && x >= l0 - .5 && x < l0 + logo + .5 && y >= l0 - .5 && y < l0 + logo + .5;
  let dots = '';
  M.forEach((row, y) => row.forEach((on, x) => {
    if (on && !inFinder(x, y) && !inLogo(x, y)) dots += `M${x + q + .5} ${y + q + .5 - dot}a${dot} ${dot} 0 1 0 .001 0z`;
  }));
  const eye = (x, y) => `<rect x="${x + q + .5}" y="${y + q + .5}" width="6" height="6" rx="1.7" fill="none" stroke="${dark}" stroke-width="1"/><rect x="${x + q + 2}" y="${y + q + 2}" width="3" height="3" rx=".9" fill="${dark}"/>`;
  const cx = q + n / 2, cy = q + n / 2, s = logo / 10; // chicken foot drawn on a 10-unit grid
  const foot = `<g transform="translate(${cx} ${cy}) scale(${s})" stroke="${accent}" stroke-width="1.35" stroke-linecap="round" fill="none">
    <path d="M0 3.6V-.4M0 -.4L-2.6 -3.4M0 -.4V-4.1M0 -.4L2.6 -3.4M0 2.2L1.5 3.6"/></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${W}">${bare ? '' : `<rect width="${W}" height="${W}" rx="2.2" fill="${light}"/>`}
    <path d="${dots}" fill="${dark}"/>${eye(0, 0)}${eye(n - 7, 0)}${eye(0, n - 7)}
    ${showLogo ? `<rect x="${q + l0 - .3}" y="${q + l0 - .3}" width="${logo + .6}" height="${logo + .6}" rx="${logo * .22}" fill="${light}"/>${foot}` : ''}</svg>`;
}
