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
      /^[\p{Ll}\p{N}(]/u.test(line);
    if (continues) {
      current.text += ' ' + line;
    } else {
      push();
      current = { text: line.replace(BULLET_RE, ''), bullet: startsBullet, section: sectionOfLine[i] };
    }
  });
  push();
  return items;
}

/**
 * @param {string[]} lines líneas del CV en orden de lectura
 */
export function parseCv(lines) {
  const text = lines.join('\n');
  const sectionOfLine = [];
  const sections = {};
  let current = 'header';
  lines.forEach((line, i) => {
    const key = headingKey(line);
    if (key) {
      current = key;
      if (!(key in sections)) sections[key] = i;
    } else if (i >= 2 && !['experience', 'projects'].includes(current) && looksLikeHeading(line)) {
      // Encabezado con nombre no estándar ("Mi camino"): cierra la sección anterior.
      current = 'unknown';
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
    items,
    dateRanges,
  };
}
