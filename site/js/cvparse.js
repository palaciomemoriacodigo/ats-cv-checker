// Estructura del CV a partir de sus líneas de texto: contacto, secciones, fechas y frases.

import { normalize, wordCount } from './textutils.js';

const HEADINGS = {
  experience: [
    'experiencia', 'experiencia laboral', 'experiencia profesional', 'experiencia de trabajo',
    'trayectoria profesional', 'historial laboral', 'historial profesional',
    'experience', 'work experience', 'professional experience', 'employment', 'employment history',
    'work history', 'career history', 'relevant experience',
  ],
  education: [
    'educacion', 'formacion', 'formacion academica', 'estudios', 'datos academicos',
    'formacion reglada', 'titulacion', 'titulaciones', 'educacion y formacion', 'formacion y educacion',
    'education', 'academic background', 'education and training', 'academic qualifications',
  ],
  skills: [
    'habilidades', 'competencias', 'aptitudes', 'conocimientos', 'habilidades tecnicas',
    'competencias tecnicas', 'conocimientos tecnicos', 'conocimientos informaticos', 'informatica',
    'habilidades y competencias', 'tecnologias', 'herramientas', 'stack tecnologico',
    'skills', 'technical skills', 'core skills', 'key skills', 'core competencies', 'competencies',
    'technologies', 'tools', 'skills and tools', 'hard skills',
  ],
  summary: [
    'perfil', 'perfil profesional', 'resumen', 'resumen profesional', 'sobre mi', 'acerca de mi',
    'objetivo', 'objetivo profesional', 'presentacion', 'extracto',
    'summary', 'professional summary', 'profile', 'professional profile', 'about me', 'about',
    'objective', 'career objective',
  ],
  languages: ['idiomas', 'lenguas', 'languages', 'language skills'],
  certifications: [
    'certificaciones', 'certificados', 'cursos', 'formacion complementaria', 'cursos y certificaciones',
    'certificaciones y cursos', 'otros cursos',
    'certifications', 'certificates', 'courses', 'licenses and certifications', 'training',
  ],
  projects: ['proyectos', 'proyectos personales', 'proyectos destacados', 'projects', 'personal projects', 'side projects'],
  other: [
    'otros datos', 'otros datos de interes', 'informacion adicional', 'datos de interes', 'intereses',
    'aficiones', 'voluntariado', 'publicaciones', 'referencias', 'logros', 'premios',
    'additional information', 'interests', 'hobbies', 'volunteering', 'publications', 'references',
    'awards', 'achievements', 'contacto', 'datos personales', 'contact', 'personal details',
  ],
};

const HEADING_LOOKUP = new Map();
for (const [key, names] of Object.entries(HEADINGS)) {
  for (const name of names) HEADING_LOOKUP.set(name, key);
}

export const BULLET_RE = /^\s*(?:[•·▪▫■□◦‣➢➤►▸●○✓✔*–—-]|\d{1,2}[.)])\s+/u;

const MONTH =
  '(?:ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|' +
  'sep(?:t(?:iembre)?)?|set(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?|' +
  'jan(?:uary)?|february|march|apr(?:il)?|june?|july?|aug(?:ust)?|september|october|november|dec(?:ember)?)';
const YEAR = '(?:19|20)\\d{2}';
const DATE_POINT = `(?:${MONTH}\\.?\\s*(?:de\\s+)?${YEAR}|\\d{1,2}[/.]${YEAR}|${YEAR})`;
const DATE_END = `(?:${DATE_POINT}|actualidad|actual|presente|hoy|present|current|now|today|ongoing)`;
/** Rango de fechas del tipo "mar 2019 – actualidad", "2018 - 2021" o "03/2019 a 05/2021". */
export const DATE_RANGE_RE = new RegExp(`${DATE_POINT}\\s*(?:[-–—/]|a|al|hasta|to|until)\\s*${DATE_END}`, 'gi');

const DATE_RANGE_PARTS_RE = new RegExp(`(${DATE_POINT})\\s*(?:[-–—/]|a|al|hasta|to|until)\\s*(${DATE_END})`, 'gi');
const MONTH_NUMBER = { ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12 };

/** Convierte "03/2021", "mar 2021", "2021" o "actualidad" en un número de mes absoluto. */
function monthIndex(text, isEnd, now) {
  const t = normalize(text);
  if (/actual|present|hoy|current|now|today|ongoing/.test(t)) return now.getFullYear() * 12 + now.getMonth();
  let m = t.match(/(\d{1,2})[/.]((?:19|20)\d{2})/);
  if (m) return Number(m[2]) * 12 + Math.min(Math.max(Number(m[1]), 1), 12) - 1;
  m = t.match(/([a-z]{3})[a-z]*\.?\s*(?:de\s+)?((?:19|20)\d{2})/);
  if (m && MONTH_NUMBER[m[1]]) return Number(m[2]) * 12 + MONTH_NUMBER[m[1]] - 1;
  m = t.match(/(?:19|20)\d{2}/);
  return m ? Number(m[0]) * 12 + (isEnd ? 11 : 0) : null;
}

/**
 * Meses de experiencia según las fechas del CV, sin contar dos veces los periodos
 * que se solapan. Devuelve null si no hay fechas que sumar.
 */
function experienceMonths(lines, sectionOfLine, hasExperience, now) {
  const months = new Set();
  lines.forEach((line, i) => {
    const section = sectionOfLine[i];
    if (hasExperience ? section !== 'experience' : ['education', 'certifications', 'languages', 'skills'].includes(section)) return;
    for (const m of line.matchAll(DATE_RANGE_PARTS_RE)) {
      const start = monthIndex(m[1], false, now);
      const end = monthIndex(m[2], true, now);
      if (start === null || end === null || end < start || end - start > 600) continue;
      for (let k = start; k <= end; k++) months.add(k);
    }
  });
  return months.size || null;
}

/**
 * Periodos con inicio y fin que aparecen en el texto, en meses absolutos.
 * @returns {{start: number, end: number, text: string, line: string}[]}
 */
export function dateRangesIn(lines, now = new Date()) {
  const out = [];
  for (const line of lines) {
    for (const m of line.matchAll(DATE_RANGE_PARTS_RE)) {
      const start = monthIndex(m[1], false, now);
      const end = monthIndex(m[2], true, now);
      if (start !== null && end !== null && end >= start) out.push({ start, end, text: m[0].replace(/\s+/g, ' '), line: line.trim() });
    }
  }
  return out;
}

const CEFR = { a1: 1, a2: 2, b1: 3, b2: 4, c1: 5, c2: 6 };
export const LEVEL_NAME = ['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/**
 * Nivel de idioma que expresa un fragmento ya normalizado, de 1 (A1) a 6 (C2).
 * Entiende el Marco Común Europeo y las fórmulas habituales ("nativo", "fluido"…).
 */
export function languageLevel(fragment) {
  const cefr = fragment.match(/(?<![a-z0-9])([abc][12])(?![a-z0-9])/);
  if (cefr) return CEFR[cefr[1]];
  if (/nativ|bilingu|lengua materna|mother tongue|proficiency/.test(fragment)) return 6;
  if (/intermedio alto|medio alto|upper intermediate|first certificate/.test(fragment)) return 4;
  if (/fluid|fluent|avanzad|advanced|alto|profesional|professional|experto|full working/.test(fragment)) return 5;
  if (/intermedi|medio|conversacion/.test(fragment)) return 3;
  if (/basic|elemental|inicial|beginner|principiante/.test(fragment)) return 2;
  return null;
}

/** Si la línea es un encabezado de sección conocido devuelve su clave; si no, null. */
export function headingKey(line) {
  const clean = normalize(line.replace(BULLET_RE, '')).replace(/[:.|]+$/g, '').replace(/[^a-z0-9 &/]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean || clean.split(' ').length > 5) return null;
  const direct = HEADING_LOOKUP.get(clean);
  if (direct) return direct;
  // "Experiencia & formación" o "Skills / Tools": se toma la primera parte reconocida.
  for (const part of clean.split(/\s*(?:&|\/| y | and )\s*/)) {
    const key = HEADING_LOOKUP.get(part.trim());
    if (key) return key;
  }
  return null;
}

/** Línea corta con pinta de título de sección, aunque no sea un nombre conocido. */
function looksLikeHeading(line) {
  const t = line.trim();
  if (t.length < 3 || BULLET_RE.test(t) || /[\d,.;:·|@/()]/.test(t)) return false;
  if (t.split(/\s+/).length > 4) return false;
  return /^\p{Lu}/u.test(t);
}

function findContact(text) {
  const email = text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
  const phone = text.match(/(?:\+|00)?\d[\d\s().-]{7,16}\d/g);
  const linkedin = /linkedin\.com\/(?:in|pub)\/[\w%-]+/i.test(text);
  // Un teléfono real tiene entre 9 y 15 dígitos y no es un rango de años.
  const validPhone = (phone || []).some((p) => {
    const digits = p.replace(/\D/g, '');
    return digits.length >= 9 && digits.length <= 15 && !/^(?:19|20)\d{2}\D+(?:19|20)\d{2}$/.test(p.trim());
  });
  return { email: Boolean(email), phone: validPhone, linkedin };
}

/** Una línea parece una lista de términos (habilidades separadas por comas, barras…). */
export function isListLike(line) {
  const words = wordCount(line);
  if (words === 0) return true;
  const separators = (line.match(/[,;|•·/]/g) || []).length;
  return separators / words >= 0.34;
}

/**
 * Agrupa las líneas visuales en frases completas: una viñeta que ocupa
 * tres líneas del PDF pasa a ser un único elemento.
 */
function buildItems(lines, sectionOfLine) {
  const items = [];
  let current = null;
  const push = () => {
    if (current) items.push(current);
    current = null;
  };
  // Una línea que llega al ancho de la página y no acaba en punto sigue en la siguiente,
  // aunque esta empiece por mayúscula ("…y Power BI" / "Report Builder (…)").
  const lengths = lines.map((l) => l.trim().length).filter(Boolean).sort((a, b) => a - b);
  const pageWidth = lengths.length >= 8 ? lengths[Math.floor(lengths.length * 0.9)] : 0;
  const fillsLine = (text) => pageWidth >= 60 && text.trim().length >= 0.8 * pageWidth;
  const dateRe = new RegExp(DATE_RANGE_RE.source, 'i');
  // Empezar en minúscula indica continuación, salvo que la línea anterior sea muy corta (un título suelto).
  const startsMidSentence = (line, previous) => /^[\p{Ll}\p{N}(]/u.test(line) && (!pageWidth || previous.trim().length >= 0.5 * pageWidth);

  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return push();
    if (headingKey(line)) return push();
    const startsBullet = BULLET_RE.test(line);
    const continues =
      current &&
      !startsBullet &&
      current.section === sectionOfLine[i] &&
      !/[.!?:;]$/.test(current.text) &&
      (startsMidSentence(line, lines[current.lines[current.lines.length - 1]]) || /,$/.test(current.text) || (fillsLine(lines[current.lines[current.lines.length - 1]]) && !dateRe.test(line)));
    if (continues) {
      current.text += ' ' + line;
      current.lines.push(i);
    } else {
      push();
      current = { text: line.replace(BULLET_RE, ''), bullet: startsBullet, section: sectionOfLine[i], lines: [i] };
    }
  });
  push();
  return items;
}

/**
 * @param {string[]} lines líneas del CV en orden de lectura
 * @param {Date} [now] fecha que se toma como «actualidad» al sumar la experiencia
 */
export function parseCv(lines, now = new Date()) {
  const text = lines.join('\n');
  const sectionOfLine = [];
  const headingOfLine = [];
  const sections = {};
  let current = 'header';
  lines.forEach((line, i) => {
    const key = headingKey(line);
    headingOfLine[i] = key;
    if (key) {
      current = key;
      if (!(key in sections)) sections[key] = i;
    } else if (i >= 2 && !['experience', 'projects'].includes(current) && looksLikeHeading(line)) {
      // Encabezado con nombre no estándar ("Mi camino"): cierra la sección anterior.
      current = 'unknown';
      // Solo se señala como título raro si lo parece de verdad: en mayúsculas o tras un salto.
      const letters = line.replace(/[^\p{L}]/gu, '');
      if ((letters.length >= 4 && letters === letters.toUpperCase()) || (lines[i - 1] || '').trim() === '') headingOfLine[i] = 'unknown';
    }
    sectionOfLine[i] = current;
  });

  const items = buildItems(lines, sectionOfLine);
  const dateRanges = (text.match(DATE_RANGE_RE) || []).length;

  return {
    text,
    lines,
    words: wordCount(text),
    contact: findContact(text),
    sections,
    sectionOfLine,
    headingOfLine,
    items,
    dateRanges,
    experienceMonths: experienceMonths(lines, sectionOfLine, 'experience' in sections, now),
  };
}
