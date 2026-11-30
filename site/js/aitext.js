// Limpia el texto que devuelve una IA de chat para quedarse solo con el CV en texto plano.

/** Marcas que los prompts piden a la IA alrededor del CV final. */
export const CV_START = '=== CV ===';
export const CV_END = '=== FIN DEL CV ===';

/** Cómo se le pide a la IA que marque un dato que no tiene, en lugar de inventarlo o preguntarlo. */
export const BLANK_EXAMPLE = '[DATO: qué falta]';

// Cualquier texto corto entre corchetes: «[DATO: …]», pero también «[X %]» o «[nombre de la empresa]».
const BLANK_RE = /\[(?!\d+\])[^\[\]\n]{1,90}\]/g;

const MARKED_RE = /={2,}\s*CV\s*={2,}[^\n]*\n([\s\S]*?)\n[^\n=]*={2,}\s*FIN(?:\s+DEL)?\s+CV\s*={2,}/i;

function cleanLine(raw) {
  let line = raw;
  if (/^\s*(```|~~~)/.test(line)) return null; // vallas de bloque de código
  if (/^\s*([-*_]\s*){3,}$/.test(line)) return null; // línea horizontal
  if (/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)) return null; // separador de tabla
  if (/^\s*\|.*\|\s*$/.test(line)) {
    line = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).filter(Boolean).join(' | ');
  }
  line = line
    .replace(/^\s{0,3}#{1,6}\s+/, '') // títulos
    .replace(/^\s*>\s?/, '') // citas
    .replace(/^(\s*)[-*+]\s+/, '$1• ') // viñetas
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|mailto:)[^)]*\)/g, '$1') // enlaces
    .replace(/(\*\*|__)(.+?)\1/g, '$2') // negrita
    .replace(/(?<![\w*])\*(?!\s)([^*]+?)(?<!\s)\*(?![\w*])/g, '$1') // cursiva
    .replace(/`([^`]+)`/g, '$1'); // código en línea
  return line.replace(/[ \t]+$/, '');
}

/**
 * @param {string} input lo que el usuario ha pegado de su IA
 * @returns {{text: string, usedMarkers: boolean}} el CV en texto plano y si venía delimitado por las marcas
 */
export function cleanAiText(input) {
  let text = String(input || '').replace(/\r\n?/g, '\n');
  const marked = text.match(MARKED_RE);
  if (marked) text = marked[1];
  const cleaned = text.split('\n').map(cleanLine).filter((line) => line !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text: cleaned, usedMarkers: Boolean(marked) };
}

/**
 * Huecos que la IA ha dejado para que los complete la persona.
 * @param {string|string[]} input texto del CV o sus líneas
 * @returns {{text: string, line: number, start: number, end: number}[]}
 */
export function findBlanks(input) {
  const lines = Array.isArray(input) ? input : String(input || '').split('\n');
  const blanks = [];
  lines.forEach((text, line) => {
    for (const m of text.matchAll(BLANK_RE)) blanks.push({ text: m[0], line, start: m.index, end: m.index + m[0].length });
  });
  return blanks;
}
