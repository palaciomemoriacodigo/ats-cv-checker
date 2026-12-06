// Convierte el texto de un CV en un documento Word (.docx) sencillo y legible por un ATS:
// una columna, sin tablas ni imágenes, con estilos estándar. Sin dependencias.

import { locale, L } from './i18n.js';
import { parseCv, DATE_RANGE_RE } from './cvparse.js';
import { wordCount } from './textutils.js';

// ---------------------------------------------------------------------------
// Estructura del documento
// ---------------------------------------------------------------------------

/**
 * Agrupa las líneas del CV en bloques: nombre, títulos de sección, cabeceras de
 * puesto, viñetas y párrafos. Las líneas partidas por el ancho de la página se unen.
 * @returns {{kind: 'name'|'heading'|'entry'|'bullet'|'text', text: string}[]}
 */
export function cvBlocks(lines) {
  const cv = parseCv(lines);
  const dateRe = new RegExp(DATE_RANGE_RE.source, 'i');
  const singleDateRe = /(?:^|[\s,·|(])(?:\d{1,2}[/.])?(?:19|20)\d{2}\)?\s*$/;
  const blocks = [];
  cv.headingOfLine.forEach((key, i) => {
    if (key && key !== 'unknown') blocks.push({ at: i, kind: 'heading', text: lines[i].trim().replace(/\s*[:：]\s*$/, '') });
  });
  for (const item of cv.items) {
    const at = item.lines[0];
    let kind = item.bullet ? 'bullet' : 'text';
    if (cv.headingOfLine[at] === 'unknown') kind = 'heading';
    else if (!item.bullet && ['experience', 'education', 'projects', 'certifications'].includes(item.section) && wordCount(item.text) <= 18 && (dateRe.test(item.text) || singleDateRe.test(item.text))) kind = 'entry';
    blocks.push({ at, kind, text: item.text });
  }
  blocks.sort((a, b) => a.at - b.at);
  if (blocks.length && blocks[0].kind === 'text') blocks[0].kind = 'name';
  return blocks.map(({ kind, text }) => ({ kind, text }));
}

// ---------------------------------------------------------------------------
// WordprocessingML
// ---------------------------------------------------------------------------

const xml = (text) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const STYLE_OF = { name: 'Title', heading: 'Heading1', entry: 'CVEntry', bullet: 'CVBullet', text: null };

function paragraph(block) {
  const style = STYLE_OF[block.kind];
  const text = block.kind === 'bullet' ? `• ${block.text}` : block.text;
  return `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`;
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function documentXml(blocks) {
  return `${HEAD}<w:document ${W}><w:body>${blocks.map(paragraph).join('')}` +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1247" w:bottom="1134" w:left="1247" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>' +
    '</w:body></w:document>';
}

const STYLES_XML = `${HEAD}<w:styles ${W}>
<w:docDefaults>
<w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="es-ES"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault>
</w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="40"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="808080"/></w:pBdr><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="CVEntry"><w:name w:val="CV Entry"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="40"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="CVBullet"><w:name w:val="CV Bullet"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="40"/><w:ind w:left="284" w:hanging="198"/></w:pPr></w:style>
</w:styles>`;

const CONTENT_TYPES_XML = `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  '</Types>';

const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const ROOT_RELS_XML = `${HEAD}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
const DOC_RELS_XML = `${HEAD}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

// ---------------------------------------------------------------------------
// ZIP sin compresión (un .docx es un ZIP con XML dentro)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** @param {{name: string, text: string}[]} files */
function zipStore(files) {
  const encoder = new TextEncoder();
  const entries = files.map((f) => ({ name: encoder.encode(f.name), data: encoder.encode(f.text) }));
  const size = entries.reduce((acc, e) => acc + 30 + e.name.length + e.data.length + 46 + e.name.length, 22);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  const DOS_DATE = ((2025 - 1980) << 9) | (1 << 5) | 1;
  let offset = 0;
  const central = [];
  for (const e of entries) {
    const crc = crc32(e.data);
    central.push({ ...e, crc, offset });
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true); // versión necesaria
    view.setUint16(offset + 6, 0x0800, true); // nombres en UTF-8
    view.setUint16(offset + 8, 0, true); // sin compresión
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, DOS_DATE, true);
    view.setUint32(offset + 14, crc, true);
    view.setUint32(offset + 18, e.data.length, true);
    view.setUint32(offset + 22, e.data.length, true);
    view.setUint16(offset + 26, e.name.length, true);
    view.setUint16(offset + 28, 0, true);
    out.set(e.name, offset + 30);
    out.set(e.data, offset + 30 + e.name.length);
    offset += 30 + e.name.length + e.data.length;
  }
  const centralStart = offset;
  for (const e of central) {
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 20, true);
    view.setUint16(offset + 8, 0x0800, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, 0, true);
    view.setUint16(offset + 14, DOS_DATE, true);
    view.setUint32(offset + 16, e.crc, true);
    view.setUint32(offset + 20, e.data.length, true);
    view.setUint32(offset + 24, e.data.length, true);
    view.setUint16(offset + 28, e.name.length, true);
    view.setUint32(offset + 42, e.offset, true);
    out.set(e.name, offset + 46);
    offset += 46 + e.name.length;
  }
  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 8, central.length, true);
  view.setUint16(offset + 10, central.length, true);
  view.setUint32(offset + 12, offset - centralStart, true);
  view.setUint32(offset + 16, centralStart, true);
  return out;
}

// ---------------------------------------------------------------------------

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Deja un texto apto para un nombre de archivo en cualquier sistema. */
const fileSafe = (text, max) => String(text || '').replace(/[^\p{L}\p{N} ._-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

/**
 * @param {string[]} lines líneas del CV
 * @param {string} [title] puesto de la oferta, para distinguir el archivo de otros CV adaptados
 * @returns {{bytes: Uint8Array, fileName: string}} el documento y un nombre de archivo sugerido
 */
export function buildCvDocx(lines, title = '') {
  const blocks = cvBlocks(lines);
  const bytes = zipStore([
    { name: '[Content_Types].xml', text: CONTENT_TYPES_XML },
    { name: '_rels/.rels', text: ROOT_RELS_XML },
    { name: 'word/document.xml', text: documentXml(blocks) },
    { name: 'word/styles.xml', text: STYLES_XML.replace('w:val="es-ES"', `w:val="${locale()}"`) },
    { name: 'word/_rels/document.xml.rels', text: DOC_RELS_XML },
  ]);
  return { bytes, fileName: cvFileName(blocks, title, 'docx') };
}

/** Nombre de archivo con la persona y el puesto: «CV Marta Ruiz - Analista de datos.docx». */
export function cvFileName(blocks, title, extension) {
  const name = fileSafe(blocks.length && blocks[0].kind === 'name' ? blocks[0].text : '', 50);
  const job = fileSafe(title, 45);
  return `CV ${name || L('adaptado', 'tailored')}${job ? ` - ${job}` : ''}.${extension}`.replace(/^CV CV /i, 'CV ');
}
