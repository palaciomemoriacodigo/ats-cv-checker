// Reconstruye las líneas de una página de PDF a partir de sus fragmentos de texto
// y detecta si está maquetada en varias columnas. Sin dependencias del navegador.

const DATE_LIKE = /(?:19|20)\d{2}/;

function buildRows(items) {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const it of sorted) {
    const last = rows[rows.length - 1];
    const tolerance = Math.max(2, 0.45 * Math.min(last ? last.h : it.h, it.h));
    if (last && Math.abs(last.y - it.y) <= tolerance) last.items.push(it);
    else rows.push({ y: it.y, h: it.h, items: [it] });
  }
  return rows;
}

/** Parte cada fila en tramos separados por huecos grandes (posibles columnas). */
function buildSegments(rows) {
  const segments = [];
  rows.forEach((row, rowIndex) => {
    row.items.sort((a, b) => a.x - b.x);
    let seg = null;
    for (const it of row.items) {
      const gap = seg ? it.x - seg.x1 : 0;
      if (seg && gap <= Math.max(14, 1.2 * row.h)) {
        const needsSpace = gap > 0.2 * row.h && !/\s$/.test(seg.text) && !/^\s/.test(it.str);
        seg.text += (needsSpace ? ' ' : '') + it.str;
        seg.x1 = Math.max(seg.x1, it.x + it.w);
      } else {
        seg = { x0: it.x, x1: it.x + it.w, y: row.y, h: row.h, row: rowIndex, text: it.str };
        segments.push(seg);
      }
    }
  });
  for (const s of segments) s.text = s.text.replace(/\s+/g, ' ').trim();
  return segments.filter((s) => s.text);
}

function letters(segs) {
  return segs.reduce((acc, s) => acc + s.text.replace(/[^\p{L}]/gu, '').length, 0);
}

function dateShare(segs) {
  return segs.filter((s) => DATE_LIKE.test(s.text) && s.text.length <= 30).length / segs.length;
}

/**
 * Busca una franja vertical vacía con texto independiente a ambos lados.
 * Fechas alineadas a la derecha o a la izquierda no cuentan como columna.
 */
function findGutter(segments, pageWidth) {
  const n = segments.length;
  if (n < 12) return null;
  let best = null;
  for (let g = 0.22 * pageWidth; g <= 0.78 * pageWidth; g += 4) {
    const left = segments.filter((s) => s.x1 <= g + 3);
    const right = segments.filter((s) => s.x0 >= g - 3);
    const crossing = n - left.length - right.length;
    if (crossing > 0.12 * n || left.length < 5 || right.length < 5) continue;
    if (Math.min(left.length, right.length) < 0.15 * n) continue;
    if (letters(left) < 80 || letters(right) < 80) continue;
    if (dateShare(left) >= 0.5 || dateShare(right) >= 0.5) continue;
    const span = (segs) => [Math.min(...segs.map((s) => s.y)), Math.max(...segs.map((s) => s.y))];
    const [l0, l1] = span(left);
    const [r0, r1] = span(right);
    const overlap = Math.min(l1, r1) - Math.max(l0, r0);
    const union = Math.max(l1, r1) - Math.min(l0, r0);
    if (union <= 0 || overlap / union < 0.3) continue;
    const balance = Math.min(left.length, right.length);
    if (!best || balance > best.balance) best = { g, balance };
  }
  return best ? best.g : null;
}

/**
 * Cuenta las tablas o rejillas: bloques de dos o más filas seguidas con tres o más celdas
 * que empiezan en las mismas posiciones. Un ATS las lee fila a fila y mezcla las celdas.
 * Una fecha alineada a la derecha son solo dos tramos y no cuenta.
 */
export function countTables(segments) {
  const byRow = new Map();
  for (const s of segments) {
    if (!byRow.has(s.row)) byRow.set(s.row, []);
    byRow.get(s.row).push(s);
  }
  const rows = [...byRow.entries()].sort((a, b) => a[0] - b[0]).map(([, segs]) => segs.map((s) => s.x0).sort((a, b) => a - b));
  const aligned = (a, b) => a.filter((x) => b.some((y) => Math.abs(x - y) <= 6)).length >= 3;
  let tables = 0;
  let run = 0;
  let prev = null;
  for (const starts of rows) {
    if (starts.length >= 3 && prev && aligned(starts, prev)) {
      run += 1;
      if (run === 1) tables += 1;
    } else {
      run = 0;
    }
    prev = starts.length >= 3 ? starts : null;
  }
  return tables;
}

/**
 * @param {{str: string, x: number, y: number, w: number, h: number}[]} items fragmentos de texto
 *        con coordenadas PDF (origen abajo a la izquierda)
 * @param {number} pageWidth ancho de la página
 * @returns {{lines: string[], columns: boolean, tables: number}}
 */
export function layoutPage(items, pageWidth) {
  const clean = items.filter((it) => it.str && it.str.trim()).map((it) => ({ ...it, h: it.h || 10 }));
  if (!clean.length) return { lines: [], columns: false, tables: 0 };
  const rows = buildRows(clean);
  const segments = buildSegments(rows);
  const gutter = findGutter(segments, pageWidth);

  if (gutter === null) {
    const lines = [];
    let prev = null;
    rows.forEach((row, i) => {
      const text = segments.filter((s) => s.row === i).map((s) => s.text).join(' ');
      if (!text) return;
      if (prev && prev.y - row.y > 1.9 * Math.max(prev.h, row.h)) lines.push('');
      lines.push(text);
      prev = row;
    });
    return { lines, columns: false, tables: countTables(segments) };
  }

  // Varias columnas: se lee primero la izquierda y luego la derecha.
  const left = segments.filter((s) => s.x1 <= gutter + 3);
  const right = segments.filter((s) => s.x0 >= gutter - 3 && !left.includes(s));
  const crossing = segments.filter((s) => !left.includes(s) && !right.includes(s));
  const top = Math.max(...[...left, ...right].map((s) => s.y));
  const byY = (a, b) => b.y - a.y || a.x0 - b.x0;
  const block = (segs) => segs.sort(byY).map((s) => s.text);
  return {
    lines: [
      ...block(crossing.filter((s) => s.y > top)),
      ...block(left),
      '',
      ...block(right),
      '',
      ...block(crossing.filter((s) => s.y <= top)),
    ],
    columns: true,
    tables: 0,
  };
}

/** Cuenta caracteres ilegibles (iconos, fuentes de símbolos). Las viñetas iniciales no cuentan. */
export function cleanOddChars(lines) {
  let odd = 0;
  const cleaned = lines.map((line) => {
    let out = line.replace(/^\s*[-�]\s*/u, '• ');
    out = out.replace(/[-�]/gu, () => {
      odd++;
      return ' ';
    });
    return out.replace(/[ \t]+/g, ' ').trimEnd();
  });
  return { lines: cleaned, odd };
}
