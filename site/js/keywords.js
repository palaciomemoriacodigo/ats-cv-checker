// Palabras clave de la oferta: diccionario de habilidades + términos propios de la oferta,
// y comprobación de su presencia en el CV.

import { stripAccents, normalize, isStop, stem, escapeRegex, detectLang } from './textutils.js';
import { isListLike } from './cvparse.js';

/**
 * Texto preparado para búsquedas. `base` y `lower` tienen la misma longitud que
 * el original, así que las posiciones encontradas valen para los tres.
 */
export function prepare(text) {
  const raw = text.normalize('NFKC');
  const base = stripAccents(raw).replace(/[‐-―_-]/g, ' ');
  return { raw, base, lower: base.toLowerCase() };
}

// ---------------------------------------------------------------------------
// Diccionario
// ---------------------------------------------------------------------------

function aliasSource(alias) {
  const body = escapeRegex(alias).replace(/ /g, '\\s+');
  const plural = /[a-z]$/.test(alias) && alias.length >= 3 ? '(?:e?s)?' : '';
  return body + plural;
}

function slug(name) {
  return normalize(name).replace(/[^a-z0-9+#]+/g, '-').replace(/^-|-$/g, '');
}

/** Convierte skills.json en entradas con sus expresiones de búsqueda. */
export function compileDict(raw) {
  const entries = [];
  const seen = new Set();
  const add = (name, type, aliases = [], cs = [], noSelf = false) => {
    const id = slug(name);
    if (seen.has(id)) return;
    seen.add(id);
    const all = new Set(aliases.map(normalize));
    if (!noSelf) all.add(normalize(name));
    const sorted = [...all].filter(Boolean).sort((a, b) => b.length - a.length);
    const re = sorted.length
      ? new RegExp(`(?<![a-z0-9.])(?:${sorted.map(aliasSource).join('|')})(?![a-z0-9+#])`, 'g')
      : null;
    const reCs = cs.length
      ? new RegExp(`(?<![A-Za-z0-9.&+])(?:${cs.map(escapeRegex).join('|')})(?![A-Za-z0-9&+#])`, 'g')
      : null;
    entries.push({ id, label: name, type, re, reCs });
  };
  for (const e of raw) {
    add(e.n, e.t, e.a, e.cs, e.noSelf);
    for (const rel of e.rel || []) add(rel, e.t);
  }
  return entries;
}

function spansOf(entry, prepared) {
  const spans = [];
  if (entry.re) for (const m of prepared.lower.matchAll(entry.re)) spans.push([m.index, m.index + m[0].length]);
  if (entry.reCs) for (const m of prepared.base.matchAll(entry.reCs)) spans.push([m.index, m.index + m[0].length]);
  return spans;
}

function overlaps(a, b) {
  return a[0] < b[1] && b[0] < a[1];
}

/**
 * Entradas del diccionario presentes en un texto. Si dos coincidencias se pisan
 * gana la más larga ("SQL Server" no cuenta además como "SQL").
 */
export function findEntries(prepared, dict) {
  const all = [];
  for (const entry of dict) {
    for (const span of spansOf(entry, prepared)) all.push({ entry, span });
  }
  all.sort((a, b) => b.span[1] - b.span[0] - (a.span[1] - a.span[0]) || a.span[0] - b.span[0]);
  const kept = [];
  for (const cand of all) {
    if (!kept.some((k) => overlaps(k.span, cand.span))) kept.push(cand);
  }
  return kept;
}

// ---------------------------------------------------------------------------
// Lectura de la oferta
// ---------------------------------------------------------------------------

const MUST_RE = /\b(requisitos|imprescindible|requerid[oa]s?|necesari[oa]s?|obligatori[oa]s?|must have|requirements?|required|qualifications|what you(?:'| wi)ll need|what we(?:'re| are) looking for|que buscamos|buscamos|minimum|essential|you have|tu perfil|perfil buscado)\b/;
const NICE_RE = /\b(valorable|se valorara|se valoraran|valoraremos|valorara|deseable|nice to have|nice to haves|preferred|preferably|bonus|desirable|seria un plus|es un plus|un plus|a plus|opcional|optional|ideally|idealmente)\b/;
const SKIP_RE = /^(que ofrecemos|ofrecemos|te ofrecemos|que te ofrecemos|beneficios|what we offer|we offer|benefits|perks|sobre nosotros|about us|quienes somos|about the company|la empresa|sobre la empresa|condiciones|salario|compensation|proceso de seleccion|hiring process|how to apply|igualdad de oportunidades|equal opportunity)\b/;
const DUTIES_RE = /^(funciones|responsabilidades|tareas|que haras|tu dia a dia|tu mision|mision|responsibilities|what you(?:'| wi)ll do|duties|the role|el puesto|descripcion)\b/;

const ALTERNATIVES_RE = /\b(o similar(es)?|o afin(es)?|o equivalentes?|o relacionad[oa]s?|or similar|or related|or equivalent|or a related)\b/;

const TYPE_WEIGHT = { tool: 3, hard: 3, cert: 3, lang: 2.5, edu: 2, soft: 1, name: 2, term: 1.5 };
const MODE_FACTOR = { must: 1.4, normal: 1, nice: 0.6 };
const MODE_RANK = { must: 2, normal: 1, nice: 0 };

const BOILERPLATE = new Set(
  `experiencia experience anos ano years year empresa company compania equipo equipos team teams trabajo work working puesto
role position job persona personas people candidato candidata candidate buscamos looking ofrecemos offer salario salary contrato
contract jornada horario incorporacion funciones responsabilidades responsibilities requisitos requirements conocimientos
knowledge valorable imprescindible nivel level alto alta high capacidad ability able minimo minima minimum least similar area areas
departamento department nuevos nuevas nuevo nueva new gran grande mejor best strong excellent good buen buena solida solido solid
demostrable proven relevante relevantes related including incluyendo oferta vacante proceso formar parte unirte join oportunidad
opportunity dia day tiempo time full part completa completo indefinido tareas tasks skills habilidades competencias uso manejo
dominio usuario use using tools herramientas entorno environment sector industria industry proyectos projects clave key diferentes
different varios varias multiple previa previo previous plus bonus perfil profile mision desarrollo development profesional
professional carrera career apply aplicar inscribete cv curriculum resume remoto remote hibrido hybrid presencial teletrabajo
ubicacion location oficina office semana week mes month meses months anual annual bruto gross horas hours tipo type general
principales main principal ademas tambien well etc realizar garantizar asegurar colaborar participar apoyar trabajar ensure
provide help make will would need want like get every todo toda ser estar tener have has being cliente clientes customers
customer client clients interno interna internal externo externa external dentro fuera within grado estudios formacion education
titulacion degree valoramos valora pensamos creemos somos estamos queremos necesitamos cuenta contar ofrece dispone requiere
requiere requiere seleccion selecciona precisa precisamos busca buscando persona responsable responsible`.split(/\s+/)
);

const PLACES_AND_DATES = new Set(
  `madrid barcelona valencia sevilla bilbao malaga zaragoza alicante murcia vigo gijon cordoba granada espana spain europa europe
emea latam usa uk eeuu ue eu london londres paris berlin lisboa lisbon portugal francia france alemania germany italia italy mexico
colombia argentina chile peru enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre january
february march april may june july august september october november december lunes martes miercoles jueves viernes sabado domingo
monday tuesday wednesday thursday friday saturday sunday`.split(/\s+/)
);

const EXCLUDED_ACRONYMS = new Set(
  'CV ETT SL SA SLU SLL SAU IT TI EU UE USA UK EEUU ASAP FAQ CEO CTO CFO COO CMO CIO VP HQ PTO NA TBD OK'.split(' ')
);

const SENIORITY = new Set('junior senior sr jr mid ssr lead trainee becario becaria practicas intern internship ii iii h m f d x'.split(' '));
const CONNECTORS = new Set('de del la el las los al a en of and y e for to the con with'.split(' '));

function lineMode(lowerLine, current) {
  const trimmed = lowerLine.replace(/^[\s\W]+/, '');
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  const headingLike = words <= 8;
  if (headingLike && SKIP_RE.test(trimmed)) return { section: 'skip', inline: null };
  if (headingLike && NICE_RE.test(trimmed) && !/[,.]\s*\S+\s+\S+\s+\S+\s+\S+/.test(trimmed)) return { section: 'nice', inline: null };
  if (headingLike && MUST_RE.test(trimmed) && words <= 6) return { section: 'must', inline: null };
  if (headingLike && DUTIES_RE.test(trimmed)) return { section: 'normal', inline: null };
  // Marcas dentro de la propia frase: "Se valorará experiencia con Tableau".
  if (NICE_RE.test(lowerLine)) return { section: current, inline: 'nice' };
  if (/\b(imprescindible|obligatori[oa]|must have|required|essential)\b/.test(lowerLine)) return { section: current, inline: 'must' };
  return { section: current, inline: null };
}

/** Tokens con su posición, sobre la línea original. */
function rawTokens(raw) {
  const out = [];
  for (const m of raw.matchAll(/[\p{L}\p{N}][\p{L}\p{N}+#&./'’]*/gu)) {
    const text = m[0].replace(/[.&/'’]+$/, '');
    if (text) out.push({ text, start: m.index, end: m.index + text.length });
  }
  return out;
}

/** Nombres propios, siglas y marcas que no están en el diccionario. */
function properTerms(prepared, takenSpans) {
  const raw = prepared.raw;
  const tokens = rawTokens(raw);
  if (!tokens.length) return [];
  const letters = raw.replace(/[^\p{L}]/gu, '');
  const upperLine = letters.length > 3 && letters === letters.toUpperCase();
  // Título escrito con mayúsculas iniciales ("Senior Data Analyst"): no son nombres propios.
  const titleCaseLine =
    tokens.length <= 8 && !/[,;:.()]/.test(raw) && tokens.every((t) => /^\p{Lu}/u.test(t.text) || isStop(normalize(t.text)));

  const cands = tokens.map((t, i) => {
    const before = raw.slice(i === 0 ? 0 : tokens[i - 1].end, t.start);
    const sentenceStart = i === 0 || /[.!?•·▪■●*]|^\s*[-–—]\s*$/.test(before);
    const low = normalize(t.text);
    if (low.length < 2 || isStop(low) || BOILERPLATE.has(low) || PLACES_AND_DATES.has(low) || SENIORITY.has(low)) return null;
    if (/^\d/.test(t.text) && !/^\d[A-Z]$/.test(t.text)) return null;
    if (takenSpans.some((s) => overlaps(s, [t.start, t.end]))) return null;
    const acronym = /^[A-Z][A-Z0-9&+#]{1,5}$/.test(t.text) && !EXCLUDED_ACRONYMS.has(t.text) && !upperLine;
    const mixed = /\p{Ll}\p{Lu}/u.test(t.text) || (/\p{L}/u.test(t.text) && /\d/.test(t.text) && t.text.length <= 10);
    const capital = /^\p{Lu}\p{Ll}/u.test(t.text) && t.text.length >= 3 && !sentenceStart && !titleCaseLine;
    return acronym || mixed || capital ? t : null;
  });

  // Une candidatos contiguos: "Looker" + "Studio" → "Looker Studio".
  const terms = [];
  let group = null;
  cands.forEach((c, i) => {
    const adjacent = group && c && raw.slice(tokens[i - 1].end, c.start) === ' ' && cands[i - 1] && group.count < 3;
    if (adjacent) {
      group.end = c.end;
      group.count++;
    } else {
      if (group) terms.push(group);
      group = c ? { start: c.start, end: c.end, count: 1 } : null;
    }
  });
  if (group) terms.push(group);
  return terms.map((g) => ({ label: raw.slice(g.start, g.end), span: [g.start, g.end] }));
}

/** Palabras con contenido de una línea, con su raíz y posición. */
function contentTokens(prepared, blockedSpans = []) {
  const out = [];
  let index = 0;
  for (const m of prepared.lower.matchAll(/[a-z0-9][a-z0-9+#]*/g)) {
    const word = m[0];
    const span = [m.index, m.index + word.length];
    const blocked = blockedSpans.some((s) => overlaps(s, span));
    out.push({ word, stem: stem(word), span, index: index++, content: !blocked && !isStop(word) && word.length >= 3 && !/^\d+$/.test(word), connector: CONNECTORS.has(word) });
  }
  return out;
}

/** Pares de palabras con contenido contiguas (permitiendo "de", "al"… en medio). */
function contentBigrams(prepared, tokens) {
  const pairs = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!tokens[i].content) continue;
    for (let j = i + 1; j < tokens.length && j <= i + 3; j++) {
      const between = prepared.lower.slice(tokens[j - 1].span[1], tokens[j].span[0]);
      if (/[^\s]/.test(between)) break;
      if (tokens[j].content) {
        pairs.push([tokens[i], tokens[j]]);
        break;
      }
      if (!tokens[j].connector) break;
    }
  }
  return pairs;
}

function stemIndex(prepared) {
  if (prepared._stems) return prepared._stems;
  const unigrams = new Map();
  const bigrams = new Map();
  for (const lineLower of prepared.lower.split('\n')) {
    const line = { lower: lineLower };
    const tokens = contentTokens(line);
    for (const t of tokens) if (t.content) unigrams.set(t.stem, (unigrams.get(t.stem) || 0) + 1);
    for (const [a, b] of contentBigrams(line, tokens)) {
      const key = a.stem + ' ' + b.stem;
      bigrams.set(key, (bigrams.get(key) || 0) + 1);
    }
  }
  prepared._stems = { unigrams, bigrams };
  return prepared._stems;
}

function phraseTest(label) {
  const norm = normalize(label);
  const re = new RegExp(`(?<![a-z0-9])${aliasSource(norm)}(?![a-z0-9+#])`, 'g');
  return (prepared) => (prepared.lower.match(re) || []).length;
}

/**
 * Nombre con el que se muestra una entrada: tal como la escribe la oferta
 * ("stakeholder management"), que es el término que conviene usar en el CV.
 */
function surfaceLabel(entry, prepared, span) {
  const surface = prepared.raw.slice(span[0], span[1]).replace(/\s+/g, ' ').trim();
  return normalize(surface) === normalize(entry.label) ? entry.label : surface;
}

/**
 * Extrae las palabras clave de una oferta.
 * @returns {{keywords: object[], lang: string|null}}
 */
export function extractJobKeywords(jdText, title, dict) {
  const lang = detectLang(jdText);
  const found = new Map();
  const note = (id, data, mode, count = 1) => {
    const prev = found.get(id);
    if (prev) {
      prev.jdCount += count;
      if (MODE_RANK[mode] > MODE_RANK[prev.mode]) prev.mode = mode;
    } else {
      found.set(id, { ...data, id, mode, jdCount: count, inTitle: false });
    }
  };

  const freqUni = new Map();
  const freqBi = new Map();
  let section = 'normal';

  for (const rawLine of jdText.normalize('NFKC').split(/\r?\n/)) {
    if (!rawLine.trim()) continue;
    const prepared = prepare(rawLine);
    const m = lineMode(prepared.lower, section);
    section = m.section;
    if (section === 'skip') continue;
    const mode = m.inline || section;

    const hits = findEntries(prepared, dict).sort((a, b) => a.span[0] - b.span[0]);
    for (const { entry, span } of hits) {
      note(entry.id, { label: surfaceLabel(entry, prepared, span), type: entry.type, src: 'dict', test: (p) => spansOf(entry, p).length }, mode);
    }
    const taken = hits.map((h) => h.span);

    // "Grado en Ingeniería, Matemáticas o similar" enumera alternativas, no requisitos.
    const propers = ALTERNATIVES_RE.test(prepared.lower) ? [] : properTerms(prepared, taken);
    for (const term of propers) {
      note('n:' + normalize(term.label), { label: term.label, type: 'name', src: 'name', test: phraseTest(term.label) }, mode);
      taken.push(term.span);
    }

    const tokens = contentTokens(prepared, taken);
    const usable = (t) => t.content && !BOILERPLATE.has(t.word) && !PLACES_AND_DATES.has(t.word);
    for (const t of tokens) {
      if (!usable(t)) continue;
      if (lang === 'es' && t.word.length > 5 && /(?:ar|ir)$/.test(t.word)) continue;
      const item = freqUni.get(t.stem) || { count: 0, mode, label: prepared.raw.slice(t.span[0], t.span[1]).toLowerCase() };
      item.count++;
      if (MODE_RANK[mode] > MODE_RANK[item.mode]) item.mode = mode;
      freqUni.set(t.stem, item);
    }
    for (const [a, b] of contentBigrams(prepared, tokens)) {
      if (!usable(a) || !usable(b)) continue;
      const key = a.stem + ' ' + b.stem;
      const item = freqBi.get(key) || { count: 0, mode, label: prepared.raw.slice(a.span[0], b.span[1]).toLowerCase() };
      item.count++;
      if (MODE_RANK[mode] > MODE_RANK[item.mode]) item.mode = mode;
      freqBi.set(key, item);
    }
  }

  // Términos repetidos en la oferta que no están en el diccionario.
  const bigrams = [...freqBi.entries()].filter(([, v]) => v.count >= 2).sort((a, b) => b[1].count - a[1].count).slice(0, 6);
  const inBigram = new Set(bigrams.flatMap(([key]) => key.split(' ')));
  const unigrams = [...freqUni.entries()]
    .filter(([key, v]) => v.count >= 3 && !inBigram.has(key))
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, Math.max(0, 8 - bigrams.length));
  for (const [key, v] of bigrams) {
    note('t:' + key, { label: v.label, type: 'term', src: 'term', test: (p) => stemIndex(p).bigrams.get(key) || 0 }, v.mode, v.count);
  }
  for (const [key, v] of unigrams) {
    note('t:' + key, { label: v.label, type: 'term', src: 'term', test: (p) => stemIndex(p).unigrams.get(key) || 0 }, v.mode, v.count);
  }

  // Lo que aparece en el propio título del puesto pesa más.
  if (title) {
    const preparedTitle = prepare(title);
    for (const { entry, span } of findEntries(preparedTitle, dict)) {
      if (!found.has(entry.id)) {
        note(entry.id, { label: surfaceLabel(entry, preparedTitle, span), type: entry.type, src: 'dict', test: (p) => spansOf(entry, p).length }, 'must', 0);
      }
      found.get(entry.id).inTitle = true;
    }
  }

  const names = [...found.values()].filter((k) => k.src === 'name');
  if (names.length > 12) {
    names.sort((a, b) => MODE_RANK[b.mode] - MODE_RANK[a.mode] || b.jdCount - a.jdCount);
    for (const extra of names.slice(12)) found.delete(extra.id);
  }

  const keywords = [...found.values()].map((k) => {
    const freq = 1 + 0.25 * Math.min(Math.max(k.jdCount - 1, 0), 2);
    const weight = TYPE_WEIGHT[k.type] * MODE_FACTOR[k.mode] * freq * (k.inTitle ? 1.5 : 1);
    return { ...k, weight: Math.round(weight * 100) / 100 };
  });
  keywords.sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label));
  return { keywords, lang };
}

// ---------------------------------------------------------------------------
// Comprobación en el CV
// ---------------------------------------------------------------------------

/**
 * Añade a cada palabra clave si aparece en el CV, cuántas veces y si lo hace
 * dentro de una frase (y no solo en una lista de habilidades).
 */
export function matchKeywords(keywords, cv) {
  const whole = prepare(cv.text);
  const sentences = cv.items
    .filter((item) => item.text.split(/\s+/).length >= 6 && !isListLike(item.text))
    .map((item) => prepare(item.text));
  const lines = cv.lines.filter((l) => l.trim()).map((l) => ({ prepared: prepare(l), loose: l.split(/\s+/).length < 6 || isListLike(l) }));
  return keywords.map((k) => {
    const count = k.test(whole);
    const inContext = count > 0 && sentences.some((s) => k.test(s) > 0);
    // Relleno: la misma palabra varias veces en una línea, o repetida en muchas líneas sueltas.
    let stuffed = false;
    if (count >= 3) {
      const perLine = lines.map((l) => ({ n: k.test(l.prepared), loose: l.loose }));
      stuffed = count >= 15 || perLine.some((l) => l.n >= 3) || perLine.filter((l) => l.n > 0 && l.loose).length >= 5;
    }
    return { id: k.id, label: k.label, type: k.type, src: k.src, mode: k.mode, weight: k.weight, found: count > 0, count, inContext, stuffed };
  });
}

/** Encaje del título del puesto con el CV, de 0 a 1. */
export function titleMatch(title, cv) {
  const clean = normalize(title.replace(/\([^)]*\)/g, ' ')).replace(/[^a-z0-9+# ]/g, ' ');
  const words = clean.split(/\s+/).filter((w) => w && !isStop(w) && !SENIORITY.has(w));
  if (!words.length) return null;
  const whole = prepare(cv.text);
  const phrase = new RegExp(`(?<![a-z0-9])${words.map(escapeRegex).join('\\s+(?:de\\s+|of\\s+)?')}(?![a-z0-9])`);
  if (phrase.test(whole.lower)) return 1;
  const { unigrams } = stemIndex(whole);
  const present = words.filter((w) => unigrams.has(stem(w)) || new RegExp(`(?<![a-z0-9])${escapeRegex(w)}(?![a-z0-9])`).test(whole.lower));
  return Math.round(0.8 * (present.length / words.length) * 100) / 100;
}
