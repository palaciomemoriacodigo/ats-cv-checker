// Compara dos versiones del texto de un CV (el original y el que devuelve una IA o el
// que se ha editado) y señala lo que es nuevo: no la redacción, sino los hechos.

import { parseCv, dateRangesIn, DATE_RANGE_RE, LEVEL_NAME, BULLET_RE } from './cvparse.js';
import { prepare, findEntries, languagesIn, ownLabel, surfaceLabel } from './keywords.js';
import { L, getLang, decimal } from './i18n.js';
import { cvBlocks } from './docx.js';
import { normalize, isStop, stem } from './textutils.js';

const UNIT_RE = /^\s*(%|€|\$|k\b|mil\b|mill[oó]n(?:es)?\b|millions?\b|billions?\b)/i;
const MULTIPLIER = { k: 1e3, mil: 1e3, millon: 1e6, millones: 1e6, million: 1e6, millions: 1e6, billion: 1e9, billions: 1e9 };

const short = (text) => (text.length > 150 ? text.slice(0, 147) + '…' : text);

/** Cifras de una línea, sin contar fechas, teléfonos ni números que forman parte de un nombre. */
function numbersIn(line, maskSpans) {
  let text = line.replace(BULLET_RE, (m) => ' '.repeat(m.length));
  const blank = (re) => { text = text.replace(re, (m) => ' '.repeat(m.length)); };
  for (const [a, b] of maskSpans) text = text.slice(0, a) + ' '.repeat(b - a) + text.slice(b);
  blank(new RegExp(DATE_RANGE_RE.source, 'gi'));
  blank(/\b\d{1,2}[/.-]\d{1,2}[/.-](?:19|20)?\d{2}\b/g); // 12/03/2021
  blank(/\b\d{1,2}[/.](?:19|20)\d{2}\b/g); // 03/2021
  blank(/\b(?:19|20)\d{2}\b/g); // años sueltos
  blank(/(?:\+|00)?\d[\d\s().-]{7,}\d/g); // teléfonos
  blank(/\S+@\S+|\b(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|es|org|net|io)\/\S*/gi); // correos y enlaces

  const out = [];
  for (const m of text.matchAll(/(?<![\p{L}\p{N}])(\d{1,3}(?:[.  ]\d{3})+|\d+)(?:[.,](\d{1,2}))?/gu)) {
    const rest = text.slice(m.index + m[0].length);
    const unit = rest.match(UNIT_RE);
    if (!unit && /^[\p{L}\p{N}]/u.test(rest)) continue; // «3D», «5S», «n8n»
    const whole = Number(m[1].replace(/[.  ]/g, ''));
    const value = (whole + (m[2] ? Number(`0.${m[2]}`) : 0)) * (unit ? MULTIPLIER[normalize(unit[1])] || 1 : 1);
    const percent = unit && unit[1] === '%';
    out.push({ key: `${value}${percent ? '%' : ''}`, text: (m[0] + (unit ? unit[0] : '')).replace(/\s+/g, ' ').trim() });
  }
  return out;
}

const tokensOf = (text) => new Set(normalize(text.replace(new RegExp(DATE_RANGE_RE.source, 'gi'), ' ').replace(/(?:19|20)\d{2}/g, ' ')).match(/[a-z0-9+#]+/g)?.filter((w) => !isStop(w) && w.length > 1).map(stem) || []);

/**
 * Resume los hechos de un CV para poder compararlo con otra versión.
 * @param {string[]} lines líneas del CV
 * @param {object[]} dict diccionario compilado
 */
export function indexCv(lines, dict, now = new Date()) {
  const numbers = new Map();
  const skills = new Map();
  const education = new Map();
  for (const line of lines) {
    if (!line.trim()) continue;
    const prepared = prepare(line);
    const hits = findEntries(prepared, dict);
    for (const { entry, span } of hits) {
      // En inglés la habilidad se nombra como la escribe el CV; el diccionario la tiene en español.
      const label = getLang() === 'en' ? surfaceLabel(entry, prepared, span) : entry.label;
      if (['tool', 'hard', 'cert'].includes(entry.type) && !skills.has(entry.id)) skills.set(entry.id, { id: entry.id, label, type: entry.type, line: line.trim() });
      if (entry.type === 'edu' && !education.has(entry.id)) education.set(entry.id, { id: entry.id, label: ownLabel(entry), line: line.trim() });
    }
    for (const n of numbersIn(line, hits.map((h) => h.span))) {
      if (!numbers.has(n.key)) numbers.set(n.key, { text: n.text, line: line.trim() });
    }
  }
  const ranges = new Map(dateRangesIn(lines, now).map((r) => [`${r.start}-${r.end}`, r]));
  return {
    numbers,
    skills,
    education,
    ranges,
    months: parseCv(lines, now).experienceMonths,
    languages: languagesIn(lines, dict),
    headers: cvBlocks(lines).filter((b) => b.kind === 'entry').map((b) => ({ text: b.text, tokens: tokensOf(b.text) })),
  };
}

function similarity(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const t of a) if (b.has(t)) shared++;
  return shared / (a.size + b.size - shared);
}

const years = (months) => decimal((months / 12).toFixed(1).replace('.0', ''));

/**
 * Lo que dice la versión nueva y no decía la original.
 * @returns {{skills: object[], numbers: object[], dates: object[], experience: string|null,
 *            languages: string[], education: object[], headers: object[], total: number}}
 */
export function findNovelties(before, after) {
  const skills = [...after.skills.values()].filter((s) => !before.skills.has(s.id));
  const education = [...after.education.values()].filter((e) => !before.education.has(e.id));
  const numbers = [...after.numbers].filter(([key]) => !before.numbers.has(key)).map(([, n]) => ({ text: n.text, line: short(n.line) })).slice(0, 12);
  const dates = [...after.ranges].filter(([key]) => !before.ranges.has(key)).map(([, r]) => ({ text: r.text, line: short(r.line) }));

  const languages = [];
  for (const [label, level] of after.languages) {
    if (!before.languages.has(label)) languages.push(L(`${label}${level ? ` ${LEVEL_NAME[level]}` : ''}: no estaba en tu CV.`, `${label}${level ? ` ${LEVEL_NAME[level]}` : ''}: it was not in your CV.`));
    else {
      const was = before.languages.get(label);
      if (level && was && level > was) languages.push(L(`${label}: tu CV decía ${LEVEL_NAME[was]} y ahora dice ${LEVEL_NAME[level]}.`, `${label}: your CV said ${LEVEL_NAME[was]} and now it says ${LEVEL_NAME[level]}.`));
      else if (level && !was) languages.push(L(`${label}: tu CV no decía el nivel y ahora dice ${LEVEL_NAME[level]}.`, `${label}: your CV did not state the level and now it says ${LEVEL_NAME[level]}.`));
    }
  }

  const experience = before.months && after.months && Math.abs(after.months - before.months) >= 3
    ? L(`Las fechas sumaban unos ${years(before.months)} años de experiencia y ahora suman ${years(after.months)}.`, `The dates added up to about ${years(before.months)} years of experience and now they add up to ${years(after.months)}.`)
    : null;

  const headers = before.headers.length
    ? after.headers.filter((h) => Math.max(...before.headers.map((b) => similarity(h.tokens, b.tokens))) < 0.5).map((h) => ({ text: short(h.text) }))
    : [];

  const total = skills.length + education.length + numbers.length + dates.length + languages.length + headers.length + (experience ? 1 : 0);
  return { skills, numbers, dates, experience, languages, education, headers, total };
}
