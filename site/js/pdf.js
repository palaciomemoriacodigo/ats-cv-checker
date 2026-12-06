// Genera el CV en PDF sin librerías: texto real (no imagen), una columna y fuentes estándar,
// que es lo que mejor leen los sistemas de selección.

import { getLang } from './i18n.js';
import { cvBlocks, cvFileName } from './docx.js';

export const PDF_MIME = 'application/pdf';

// Anchos de Helvetica y Helvetica-Bold (milésimas del cuerpo) para los códigos 32–255 de la
// codificación WinAnsi. Vienen de las métricas estándar de Adobe.
const WIDTHS = {
  regular: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,556,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,556,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,556,556,333,556,537,278,333,556,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],
  bold: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,556,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,556,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,556,556,333,611,556,278,333,556,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556],
};

// Caracteres de WinAnsi que no coinciden con su código Unicode.
const SPECIAL = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
// Sustitutos razonables de lo que la fuente no tiene.
const FALLBACK = { '→': '-', '←': '-', '▪': '•', '■': '•', '●': '•', '◦': '•', '‣': '•', '✓': '', '✔': '', '★': '*', '−': '-', '‐': '-', '‑': '-', ' ': ' ', ' ': ' ', '​': '', '\t': ' ' };

/** Códigos WinAnsi de un texto. Lo que la fuente no puede pintar se aproxima o se cambia por «?». */
export function toWinAnsi(text) {
  const codes = [];
  for (const char of String(text)) {
    const code = char.codePointAt(0);
    if ((code >= 32 && code <= 126) || (code >= 0xa0 && code <= 0xff)) codes.push(code);
    else if (SPECIAL[char]) codes.push(SPECIAL[char]);
    else if (char in FALLBACK) codes.push(...toWinAnsi(FALLBACK[char]));
    else {
      // Una letra con un acento que la fuente no tiene se queda sin él: «ő» pasa a «o».
      const plain = char.normalize('NFKD').replace(/[̀-ͯ]/g, '');
      if (plain && plain !== char) codes.push(...toWinAnsi(plain));
      else if (code > 32) codes.push(63);
    }
  }
  return codes;
}

const widthOf = (codes, font, size) => (codes.reduce((sum, c) => sum + (WIDTHS[font][c - 32] || 556), 0) * size) / 1000;

/** Parte un texto en líneas que caben en el ancho dado. Una palabra más larga que la línea se corta. */
export function wrapText(text, font, size, maxWidth) {
  const lines = [];
  let line = [];
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    let codes = toWinAnsi(word);
    if (!codes.length) continue;
    const candidate = line.length ? [...line, 32, ...codes] : codes;
    if (widthOf(candidate, font, size) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line.length) lines.push(line);
    while (widthOf(codes, font, size) > maxWidth) {
      let cut = codes.length - 1;
      while (cut > 1 && widthOf(codes.slice(0, cut), font, size) > maxWidth) cut -= 1;
      lines.push(codes.slice(0, cut));
      codes = codes.slice(cut);
    }
    line = codes;
  }
  if (line.length) lines.push(line);
  return lines;
}

// A4 en puntos, con márgenes de unos dos centímetros.
const PAGE = { width: 595.28, height: 841.89, left: 56, right: 56, top: 58, bottom: 56 };
const STYLE = {
  name: { font: 'bold', size: 20, before: 0, after: 2, lead: 1.2 },
  heading: { font: 'bold', size: 11.5, before: 15, after: 7, lead: 1.25, rule: true },
  entry: { font: 'bold', size: 10.5, before: 7, after: 1, lead: 1.38 },
  bullet: { font: 'regular', size: 10.5, before: 0, after: 1.5, lead: 1.38, indent: 13 },
  text: { font: 'regular', size: 10.5, before: 0, after: 1.5, lead: 1.38 },
};

const hex = (codes) => codes.map((c) => c.toString(16).padStart(2, '0')).join('');
const num = (n) => Number(n.toFixed(2)).toString();

/** Reparte los bloques del CV en páginas y devuelve las instrucciones de dibujo de cada una. */
function layout(blocks) {
  const pages = [[]];
  const maxWidth = PAGE.width - PAGE.left - PAGE.right;
  let y = PAGE.height - PAGE.top;
  let first = true;
  const newPage = () => {
    pages.push([]);
    y = PAGE.height - PAGE.top;
    first = true;
  };
  for (const block of blocks) {
    const style = STYLE[block.kind] || STYLE.text;
    const indent = style.indent || 0;
    const text = block.kind === 'bullet' ? block.text.replace(/^\s*[•\-–*▪■●◦‣]\s+/, '') : block.text;
    const lines = wrapText(text, style.font, style.size, maxWidth - indent);
    if (!lines.length) continue;
    const step = style.size * style.lead;
    // Un título no se queda solo al pie de la página: se lleva al menos dos líneas de lo que sigue.
    const keep = block.kind === 'heading' || block.kind === 'entry' ? step * 3.2 : step;
    if (!first && y - style.before - keep < PAGE.bottom) newPage();
    if (!first) y -= style.before;
    lines.forEach((codes, i) => {
      if (y - step < PAGE.bottom) newPage();
      y -= step;
      const page = pages[pages.length - 1];
      const fontRef = style.font === 'bold' ? 'F2' : 'F1';
      if (block.kind === 'bullet' && i === 0) page.push(`BT /F1 ${num(style.size)} Tf ${num(PAGE.left + 2)} ${num(y)} Td <95> Tj ET`);
      page.push(`BT /${fontRef} ${num(style.size)} Tf ${num(PAGE.left + indent)} ${num(y)} Td <${hex(codes)}> Tj ET`);
      first = false;
    });
    if (style.rule) {
      const at = y - 4.5;
      pages[pages.length - 1].push(`${num(PAGE.left)} ${num(at)} m ${num(PAGE.width - PAGE.right)} ${num(at)} l S`);
    }
    y -= style.after;
  }
  return pages;
}

/** Texto de un campo de información del PDF, en UTF-16 para que admita cualquier carácter. */
function infoString(text) {
  let out = 'feff';
  for (let i = 0; i < text.length; i += 1) out += text.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${out}>`;
}

/**
 * @param {string[]} lines líneas del CV
 * @param {string} [title] puesto, para el nombre del archivo
 * @returns {{bytes: Uint8Array, fileName: string, pages: number}}
 */
export function buildCvPdf(lines, title = '') {
  const blocks = cvBlocks(lines);
  const pages = layout(blocks);
  const objects = [];
  const add = (body) => objects.push(body);
  const catalog = add('');
  const tree = add('');
  const regular = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = pages.map((ops) => {
    const stream = `0.06 0.09 0.16 rg 0.78 0.81 0.87 RG 0.75 w\n${ops.join('\n')}\n`;
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
    return add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R >> >> /Contents ${content} 0 R >>`);
  });
  const name = blocks.length && blocks[0].kind === 'name' ? blocks[0].text : 'CV';
  const info = add(`<< /Title ${infoString(`CV ${name}`.replace(/^CV CV /i, 'CV '))} /Producer ${infoString('ATS CV Checker')} >>`);
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R /Lang (${getLang()}) >>`;
  objects[tree - 1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`;

  // Todo el archivo es ASCII (el texto va en hexadecimal), así que cada carácter es un byte.
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i += 1) bytes[i] = out.charCodeAt(i);
  return { bytes, fileName: cvFileName(blocks, title, 'pdf'), pages: kids.length };
}
