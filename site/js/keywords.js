// Lectura de la oferta (secciones, requisitos y palabras clave) y comprobación
// de cada cosa en el CV.

import { stripAccents, normalize, isStop, stem, escapeRegex, detectLang } from './textutils.js';
import { isListLike, languageLevel, LEVEL_NAME, BULLET_RE } from './cvparse.js';
import { L, getLang, decimal } from './i18n.js';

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

// Encabezados: `exact` debe ser la línea entera; `has` basta con que aparezca en una línea corta.
const HEADINGS = [
  ['skip', {
    exact: /^(condiciones|salario|la empresa|empresa|ubicacion|location|contacto)$/,
    has: /\b(ofrecemos|beneficios|what we offer|we offer|benefits|perks|sobre nosotros|about us|quienes somos|about the company|sobre la empresa|about [a-z]+ (inc|ltd|group)|compensation|proceso de seleccion|hiring process|how to apply|como aplicar|igualdad de oportunidades|equal opportunit|por que (nosotros|unirte|trabajar)|why (us|join|work)|nuestra cultura|our culture|our values|nuestros valores|diversidad e inclusion|diversity)\b/,
  }],
  ['nice', {
    exact: /^(plus|bonus|deseable|deseables|valorable|valorables)$/,
    has: /\b(se valora|se valoran|se valorara|se valoraran|valoraremos|valoramos|que valoramos|nice to have|nice to haves|preferred|desirable|requisitos (deseables|valorables)|seria un plus|suma puntos|puntos extra|bonus points)\b/,
  }],
  ['must', {
    exact: /^(perfil|tu perfil|experiencia|formacion|conocimientos|competencias|habilidades|skills|about you|your profile|profile|essential|buscamos)$/,
    has: /\b(requisitos|imprescindible|imprescindibles|que buscamos|a quien buscamos|perfil buscado|que necesitas|que pedimos|que esperamos de ti|requirements|qualifications|what you(?:'|’| wi)ll need|what we(?:'|’| a)re looking for|must haves?|what you bring|who you are|experiencia requerida|conocimientos requeridos)\b/,
  }],
  ['duties', {
    exact: /^(mision|tu mision|el puesto|the role|descripcion|descripcion del puesto|descripcion de la oferta|tu rol|your role|the job|acerca del empleo|about the job)$/,
    has: /\b(funciones|responsabilidades|tareas|que haras|que vas a hacer|tu dia a dia|responsibilities|what you(?:'|’| wi)ll do|duties|about the role|en que consiste)\b/,
  }],
];

const NICE_INLINE_RE = /\b(valorable|se valora|se valoran|se valorara|se valoraran|valoraremos|valorara|deseable|nice to have|preferred|preferably|bonus|desirable|seria un plus|es un plus|un plus|a plus|opcional|optional|ideally|idealmente)\b/;
// «3 años en ventas, idealmente en industria»: solo lo que va detrás de la coma es un extra.
const NICE_TAIL_RE = /[,;(]\s*(?:y\s+)?(?:idealmente|ideally|preferably|valorable|deseable|se valora\w*)\b/;
const MUST_INLINE_RE = /\b(imprescindible|obligatori[oa]|must have|required|essential|indispensable)\b/;

// Frases en las que habla la empresa de sí misma: no describen el puesto.
const COMPANY_STRONG_RE = /\b(somos|contamos con|lider(es)?|referentes?|fundad[oa]|multinacional|con sede en|presencia en|propuesta de valor|nuestro adn|we are|we're|leading|founded|headquartered|our mission|nuestra mision|millones de|million)\b/;
const COMPANY_WEAK_RE = /\b(nuestr[oa]s?|trabajamos (con|para)|ofrecemos|unete|te esperamos|creemos|nos (dedicamos|apasiona|encanta|importa)|apasionad[oa]s? (por|de)|te apasion[ae]|our|join (us|our)|we offer|we believe|do you want|passionate about)\b/;

// Texto legal que muchas ofertas añaden al final.
const LEGAL_RE = /\b(politica de privacidad|proteccion de datos personales|tratamiento de (sus|tus|los) datos|datos personales|responsable del tratamiento|privacy policy|personal data|equal opportunity employer|igualdad de oportunidades|no discriminacion)\b/;

// Frases que expresan un requisito aunque la oferta no tenga secciones.
const REQUIREMENT_CUE_RE = /\b(experiencia (en|con|de|como|minima|previa|demostrable)|conocimientos? (de|en|sobre)|dominio de|manejo de|se requiere|se necesita|se precisa|imprescindible|necesario|requisito|formacion en|titulacion|estudios de|nivel (alto|medio|avanzado) de|experience (in|with|as)|knowledge of|proficien\w+ (in|with)|required|must have|familiarity with|background in|degree in)\b/;

// Líneas administrativas que no son un requisito del candidato.
const ADMIN_RE = /^(fecha limite|deadline|application deadline|fecha de (inicio|incorporacion)|salario|salary|ubicacion|location|horario|jornada|tipo de contrato|contrato|incorporacion|vacantes|referencia|ref\b)/;

const ALTERNATIVES_RE = /\b(o similar(es)?|o afin(es)?|o equivalentes?|o relacionad[oa]s?|o (una |un )?(disciplina|carrera|titulacion|area|campo|rama)s? (relacionad|afin|similar)\w*|or similar|or related|or equivalent|or a related)\b/;

// Tras normalizar, "2-3 años" llega como "2 3 anos".
const YEARS_RE = /(?<!\d)(?:(\d{1,2})\s*(?:[-–—]|a|to|o|\s)\s*)?(\d{1,2})\s*\+?\s*(?:anos?|years?|yrs?)\b/;

const TYPE_WEIGHT = { tool: 3, hard: 3, cert: 3, lang: 2.5, edu: 2.5, exp: 3, soft: 1, name: 2 };
const MODE_FACTOR = { must: 1.4, normal: 1, nice: 0.6 };
const MODE_RANK = { must: 2, normal: 1, nice: 0 };
const LEVEL_WORD_ES = ['', 'básico', 'básico', 'intermedio', 'intermedio alto', 'avanzado', 'nativo'];
const LEVEL_WORD_EN = ['', 'basic', 'basic', 'intermediate', 'upper-intermediate', 'advanced', 'native'];
const levelWord = (level) => (getLang() === 'en' ? LEVEL_WORD_EN : LEVEL_WORD_ES)[level];

// Idiomas y titulaciones tienen nombre propio en el diccionario (en español). En inglés se
// muestran con este; el resto de habilidades se muestra tal como las escribe la oferta.
const EN_LABEL = {
  ingles: 'English', frances: 'French', aleman: 'German', italiano: 'Italian', portugues: 'Portuguese', espanol: 'Spanish',
  catalan: 'Catalan', euskera: 'Basque', gallego: 'Galician', chino: 'Chinese', arabe: 'Arabic', ruso: 'Russian',
  japones: 'Japanese', neerlandes: 'Dutch', polaco: 'Polish', rumano: 'Romanian', sueco: 'Swedish', danes: 'Danish',
  coreano: 'Korean', turco: 'Turkish', ucraniano: 'Ukrainian', griego: 'Greek', noruego: 'Norwegian', hindi: 'Hindi', hebreo: 'Hebrew',
  'grado-universitario': 'University degree', master: 'Master’s degree', doctorado: 'PhD',
  'formacion-profesional': 'Vocational qualification', bachillerato: 'High school diploma', eso: 'Secondary education',
};
export const ownLabel = (entry) => (getLang() === 'en' && EN_LABEL[entry.id]) || entry.label;
const EDU_LEVEL = { eso: 1, bachillerato: 2, 'formacion-profesional': 3, 'grado-universitario': 4, master: 5, doctorado: 6 };

const NOT_A_NAME = new Set(
  `experiencia experience conocimientos knowledge nivel level grado master titulacion formacion estudios requisitos funciones
responsabilidades buscamos valorable imprescindible deseable capacidad habilidad habilidades competencias dominio manejo persona
candidato candidata empresa equipo puesto perfil fecha salario contrato jornada horario incorporacion ubicacion disponibilidad
solidos solidas buenos buenas alto alta ingles espanol office madrid barcelona valencia sevilla bilbao malaga zaragoza alicante
murcia espana spain europa europe emea latam remote remoto hibrido hybrid presencial enero febrero marzo abril mayo junio julio
agosto septiembre octubre noviembre diciembre january february march april may june july august september october november
december strong excellent good ability skills team work working years year anos ano plus bonus`.split(/\s+/)
);

const EXCLUDED_ACRONYMS = new Set(
  'CV ETT SL SA SLU SLL SAU IT TI EU UE USA UK EEUU ASAP FAQ CEO CTO CFO COO CMO CIO VP HQ PTO NA TBD OK A1 A2 B1 B2 C1 C2'.split(' ')
);

const SENIORITY = new Set('junior senior sr jr mid ssr lead trainee becario becaria practicas intern internship ii iii h m f d x'.split(' '));

function headingKind(raw) {
  const isBullet = BULLET_RE.test(raw);
  const low = normalize(raw.replace(BULLET_RE, '')).replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  const words = low.split(/\s+/).filter(Boolean).length;
  if (!low || words > 8 || /\.$/.test(raw.trim()) || (isBullet && !/:\s*$/.test(raw))) return null;
  for (const [kind, { exact, has }] of HEADINGS) {
    if (exact.test(low) || has.test(low)) return kind;
  }
  return null;
}

/** Encabezado que no reconocemos pero que claramente abre otro bloque de la oferta. */
function looksLikeOtherHeading(raw, next, section) {
  const text = raw.trim();
  const words = text.split(/\s+/).length;
  if (BULLET_RE.test(text) || words > 12) return false;
  const letters = text.replace(/[^\p{L}]/gu, '');
  if (/[:!?]$/.test(text) || (letters.length > 3 && letters === letters.toUpperCase())) return true;
  // Línea suelta sin punto seguida de un párrafo: típico título de bloque comercial.
  const openEnded = !/[.,;]$/.test(text) && next && next.split(/\s+/).length > 14;
  return openEnded && section !== 'must' && section !== 'nice';
}

function splitSentences(text) {
  return text.split(/(?<=[.!?])\s+(?=[\p{Lu}¿¡])/u).map((t) => t.trim()).filter(Boolean);
}

/** "visualización y limpieza de datos" también dice "visualización de datos". */
function expandCoordination(raw) {
  const out = [];
  const re = /(\p{L}{4,})((?:,\s*\p{L}{4,}){0,3})\s+(?:y|e|o|u|and|or)\s+\p{L}{4,}\s+(de|del|of|en)\s+(\p{L}{3,})(\s+\p{L}{4,})?/giu;
  for (const m of raw.matchAll(re)) {
    const heads = [m[1], ...m[2].split(',').map((h) => h.trim()).filter(Boolean)];
    for (const head of heads) {
      out.push(`${head} ${m[3]} ${m[4]}`);
      if (m[5]) out.push(`${head} ${m[3]} ${m[4]}${m[5]}`);
    }
  }
  return out;
}

/** Texto de una línea más sus expansiones, listo para buscar en él. */
function prepareExpanded(text) {
  const extra = expandCoordination(text);
  const prepared = prepare(extra.length ? `${text} ; ${extra.join(' ; ')}` : text);
  prepared.ownLength = text.length;
  return prepared;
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

/** Nombres propios, siglas y marcas de una frase de requisitos que no están en el diccionario. */
function properTerms(prepared, takenSpans, companyTokens) {
  const raw = prepared.raw.slice(0, prepared.ownLength ?? prepared.raw.length);
  const tokens = rawTokens(raw);
  if (!tokens.length) return [];
  const letters = raw.replace(/[^\p{L}]/gu, '');
  const upperLine = letters.length > 3 && letters === letters.toUpperCase();
  const titleCaseLine =
    tokens.length <= 8 && !/[,;:.()]/.test(raw) && tokens.every((t) => /^\p{Lu}/u.test(t.text) || isStop(normalize(t.text)));

  const cands = tokens.map((t, i) => {
    const before = raw.slice(i === 0 ? 0 : tokens[i - 1].end, t.start);
    const sentenceStart = i === 0 || /[.!?•·▪■●*]|^\s*[-–—]\s*$/.test(before);
    const low = normalize(t.text);
    if (low.length < 2 || isStop(low) || NOT_A_NAME.has(low) || SENIORITY.has(low) || companyTokens.has(low)) return null;
    if (/^\d/.test(t.text) && !/^\d[A-Z]$/.test(t.text)) return null;
    if (takenSpans.some((s) => overlaps(s, [t.start, t.end]))) return null;
    const acronym = /^[A-Z][A-Z0-9&+#]{1,5}$/.test(t.text) && !EXCLUDED_ACRONYMS.has(t.text) && !upperLine;
    const mixed = /\p{Ll}\p{Lu}/u.test(t.text) || (/\p{L}/u.test(t.text) && /\d/.test(t.text) && t.text.length <= 10 && !EXCLUDED_ACRONYMS.has(t.text.toUpperCase()));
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

function stemSet(prepared) {
  if (!prepared._stems) {
    prepared._stems = new Set((prepared.lower.match(/[a-z0-9][a-z0-9+#]*/g) || []).filter((w) => !isStop(w)).map(stem));
  }
  return prepared._stems;
}

function phraseTest(label) {
  const re = new RegExp(`(?<![a-z0-9])${aliasSource(normalize(label))}(?![a-z0-9+#])`, 'g');
  return (prepared) => (prepared.lower.match(re) || []).length;
}

/**
 * Nombre con el que se muestra una entrada: tal como la escribe la oferta
 * ("stakeholder management"), que es el término que conviene usar en el CV.
 */
export function surfaceLabel(entry, prepared, span) {
  const surface = prepared.raw.slice(span[0], span[1]).replace(/\s+/g, ' ').trim();
  if (normalize(surface) === normalize(entry.label)) return entry.label;
  const letters = surface.replace(/[^\p{L}]/gu, '');
  const shouting = letters.length > 5 && letters === letters.toUpperCase();
  return shouting ? surface.charAt(0) + surface.slice(1).toLowerCase() : surface;
}

/** Empresa que publica la oferta: nombres propios de las frases en las que habla de sí misma. */
function companyNames(sentences) {
  const names = new Set();
  for (const sentence of sentences) {
    rawTokens(sentence).forEach((t, i) => {
      if (/^\p{Lu}\p{L}{2,}/u.test(t.text) && (i > 0 || /^\p{Lu}\p{Ll}+\s+(es|is|somos)\b/u.test(sentence))) names.add(normalize(t.text));
    });
  }
  return names;
}

/**
 * Lee una oferta y devuelve lo que pide.
 * @returns {{keywords: object[], requirements: {text: string, mode: string, kw: string[]}[], lang: string|null}}
 *   Cada palabra clave lleva `evaluate(cv)`, que dice si el CV la cubre.
 */
export function extractJobKeywords(jdText, title, dict) {
  const lang = detectLang(jdText);
  const rawLines = jdText.normalize('NFKC').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const eduEntries = dict.filter((e) => e.type === 'edu');

  // 1. Secciones.
  const lines = [];
  let section = 'intro';
  rawLines.forEach((raw, i) => {
    const kind = headingKind(raw);
    if (kind) {
      section = kind;
      const inline = raw.match(/:\s*(\S.{8,})$/);
      if (inline) lines.push({ raw: inline[1], section });
      return;
    }
    if (looksLikeOtherHeading(raw, rawLines[i + 1], section)) {
      section = 'other';
      return;
    }
    lines.push({ raw, section });
  });
  const hasRequirementSection = lines.some((l) => l.section === 'must' || l.section === 'nice');

  // 2. Frases útiles de cada línea, descartando la voz de la empresa.
  const companyVoice = [];
  const units = [];
  for (const line of lines) {
    if (line.section === 'skip') continue;
    const inRequirements = line.section === 'must' || line.section === 'nice';
    if (LEGAL_RE.test(normalize(line.raw))) continue;
    if (inRequirements) {
      units.push({ text: line.raw, section: line.section, requirement: true });
      continue;
    }
    for (const sentence of splitSentences(line.raw)) {
      const low = normalize(sentence);
      const company = COMPANY_STRONG_RE.test(low) || (line.section !== 'duties' && COMPANY_WEAK_RE.test(low));
      if (company) {
        companyVoice.push(sentence);
        continue;
      }
      units.push({ text: sentence, section: line.section, requirement: !hasRequirementSection && REQUIREMENT_CUE_RE.test(low) });
    }
  }
  const companyTokens = companyNames(companyVoice);

  // 3. Palabras clave y requisitos.
  const found = new Map();
  const requirements = [];
  let where = null; // frase de la oferta que se está leyendo: cada palabra clave recuerda dónde apareció
  const note = (id, data, mode) => {
    const prev = found.get(id);
    if (prev) {
      prev.jdCount++;
      if (MODE_RANK[mode] > MODE_RANK[prev.mode]) prev.mode = mode;
      return prev;
    }
    const item = { ...data, id, mode, jdCount: 1, inTitle: false, where };
    found.set(id, item);
    return item;
  };
  const dictItem = (entry, label) => ({ label, type: entry.type, src: 'dict', evaluate: (cv) => ({ count: spansOf(entry, cv.whole).length }), test: (p) => spansOf(entry, p).length });

  for (const unit of units) {
    const prepared = prepareExpanded(unit.text);
    const low = prepared.lower.slice(0, prepared.ownLength);
    const sentence = unit.text.replace(BULLET_RE, '').trim();
    where = sentence.length > 240 ? sentence.slice(0, 237) + '…' : sentence;
    if (ADMIN_RE.test(low.replace(/^[^a-z0-9]+/, ''))) continue;
    const base = MUST_INLINE_RE.test(low) || unit.section === 'must' ? 'must' : unit.section === 'nice' ? 'nice' : 'normal';
    const tail = low.search(NICE_TAIL_RE);
    const split = tail > 12 && base !== 'nice';
    const mode = NICE_INLINE_RE.test(low) && !split ? 'nice' : base;
    const modeAt = (span) => (split && span[0] > tail ? 'nice' : mode);
    const ids = [];
    const hits = findEntries(prepared, dict).sort((a, b) => a.span[0] - b.span[0]);
    const taken = hits.map((h) => h.span);

    // Titulación: si la frase ofrece varias ("Grado o FP"), basta con la más baja.
    const eduHits = hits.filter((h) => h.entry.type === 'edu');
    const eduHit = eduHits.sort((a, b) => EDU_LEVEL[a.entry.id] - EDU_LEVEL[b.entry.id])[0];
    if (eduHit && unit.requirement) {
      const required = EDU_LEVEL[eduHit.entry.id];
      const fields = unit.text.slice(eduHit.span[1]).match(/\b(?:en|in|de)\s+(\p{Lu}.+?)[.;]?$/u);
      const item = note(eduHit.entry.id, {
        label: ownLabel(eduHit.entry), type: 'edu', src: 'dict',
        fields: fields ? fields[1].trim() : null,
        evaluate(cv) {
          const level = Math.max(0, ...eduEntries.filter((e) => spansOf(e, cv.whole).length).map((e) => EDU_LEVEL[e.id]));
          const about = this.fields ? L(` La oferta la pide en: ${this.fields}. Comprueba que la tuya encaja.`, ` The job ad asks for it in: ${this.fields}. Check that yours fits.`) : '';
          return level >= required
            ? { count: 1, note: L(`Tu CV indica una titulación de ese nivel o superior.${about}`, `Your CV shows a qualification at that level or higher.${about}`) }
            : { count: 0, note: L(`No encuentro en tu CV una titulación de ese nivel.${about}`, `I cannot find a qualification at that level in your CV.${about}`) };
        },
      }, mode);
      ids.push(item.id);
    }

    // Años de experiencia.
    const years = /experienc/.test(low) ? low.match(YEARS_RE) : null;
    if (years && unit.requirement) {
      const min = Number(years[1] || years[2]);
      const range = years[1] ? `${years[1]}-${years[2]}` : min;
      const label = L(`${range} ${min === 1 && !years[1] ? 'año' : 'años'} de experiencia`, `${range} ${min === 1 && !years[1] ? 'year' : 'years'} of experience`);
      // «3 años de experiencia en marketing digital»: lo que acompaña a los años dice en qué.
      const fieldHits = findEntries(prepared, dict).filter((h) => !['lang', 'edu', 'soft'].includes(h.entry.type));
      const field = fieldHits.map((h) => h.entry);
      const fieldLabel = fieldHits.slice(0, 2).map((h) => surfaceLabel(h.entry, prepared, h.span)).join(L(' o ', ' or '));
      const item = note('exp:years', {
        label, type: 'exp', src: 'rule',
        evaluate(cv) {
          if (!cv.experienceMonths) return { count: 0, neutral: true, note: L('No he podido sumar tu experiencia porque no encuentro fechas de inicio y fin en tu CV.', 'I could not add up your experience because I cannot find start and end dates in your CV.') };
          const asYears = (months) => decimal((months / 12).toFixed(1).replace('.0', ''));
          const total = asYears(cv.experienceMonths);
          const enough = cv.experienceMonths >= min * 12 - 2;
          if (!enough) return { count: 0, note: L(`Las fechas de tu CV suman unos ${total} años de experiencia en total, por debajo de los ${min} que pide la oferta.`, `The dates in your CV add up to about ${total} years of experience in total, below the ${min} the job ad asks for.`) };
          // De esos años, cuántos son en puestos donde el CV menciona aquello en lo que se pide la experiencia.
          const jobs = cv.jobs || [];
          if (!field.length || !jobs.length) return { count: 1, note: L(`Las fechas de tu CV suman unos ${total} años de experiencia en total; comprueba que sean en puestos parecidos.`, `The dates in your CV add up to about ${total} years of experience in total; check that they are in similar jobs.`) };
          const related = new Set();
          for (const job of jobs) {
            const text = prepare(job.text);
            if (field.some((entry) => spansOf(entry, text).length)) job.months.forEach((m) => related.add(m));
          }
          if (related.size >= cv.experienceMonths - 2) return { count: 1, note: L(`Las fechas de tu CV suman unos ${total} años de experiencia, en puestos donde mencionas ${fieldLabel}.`, `The dates in your CV add up to about ${total} years of experience, in jobs where you mention ${fieldLabel}.`) };
          const short = related.size < min * 12 - 2;
          return { count: 1, note: L(
            `Las fechas de tu CV suman unos ${total} años de experiencia en total, pero solo unos ${asYears(related.size)} en puestos donde mencionas ${fieldLabel}.${short ? ` Si la oferta pide los ${min} años en eso, puede que no llegues: valóralo, o cuenta en cada puesto lo que hiciste de verdad relacionado.` : ''}`,
            `The dates in your CV add up to about ${total} years of experience in total, but only about ${asYears(related.size)} in jobs where you mention ${fieldLabel}.${short ? ` If the job ad wants the ${min} years in that, you may fall short: weigh it up, or say in each job what you really did that relates to it.` : ''}`) };
        },
      }, mode);
      ids.push(item.id);
    }

    // "A3 o Sage": dos coincidencias unidas por «o» son alternativas; basta con una.
    const altOf = new Map();
    hits.forEach((h, i) => {
      const prev = hits[i - 1];
      if (prev && /^\s*(?:o|u|or|\/)\s*$/.test(prepared.lower.slice(prev.span[1], h.span[0]))) {
        const group = altOf.get(prev) || `alt:${units.indexOf(unit)}:${i}`;
        altOf.set(prev, group);
        altOf.set(h, group);
      }
    });

    for (const hit of hits) {
      const { entry, span } = hit;
      if (entry.type === 'edu') continue;
      if (entry.type === 'soft' && !unit.requirement) continue;
      // Lo que sigue a la titulación es su especialidad ("Grado en Marketing"), no una habilidad aparte.
      if (eduHit && unit.requirement && entry.type !== 'lang' && span[0] > eduHit.span[0]) continue;
      const alt = altOf.get(hit);
      if (entry.type === 'lang') {
        // Idioma con nivel: "Inglés fluido (nivel mínimo C1)".
        const around = low.slice(Math.max(0, span[0] - 25), span[0]) + ' | ' + low.slice(span[1], span[1] + 60).split(/[,;]| y | and /)[0] + ' ' + (low.match(/\(([^)]*)\)/) || ['', ''])[1];
        const required = languageLevel(low.slice(span[1], span[1] + 60)) || languageLevel(around);
        const name = ownLabel(entry);
        // Solo se muestra el nivel MCER si la oferta lo escribe; si dice "fluido", se describe con palabras.
        const explicit = /(?<![a-z0-9])[abc][12](?![a-z0-9])/.test(around);
        const levelLabel = (level) => (explicit ? `${name} ${LEVEL_NAME[level]}` : L(`${name} ${levelWord(level)}`, `${levelWord(level).charAt(0).toUpperCase()}${levelWord(level).slice(1)} ${name}`));
        const item = note('lang:' + entry.id, {
          label: required ? levelLabel(required) : name, type: 'lang', src: 'dict', required,
          evaluate(cv) {
            const level = cv.languageLevel(entry);
            if (level === undefined) return { count: 0, note: L('Tu CV no menciona este idioma.', 'Your CV does not mention this language.') };
            if (!this.required) return { count: 1 };
            if (level === null) return { count: 1, note: L(`Tu CV menciona el idioma pero no el nivel; la oferta pide ${LEVEL_NAME[this.required]}. Indícalo con la escala A1–C2.`, `Your CV mentions the language but not the level; the job ad asks for ${LEVEL_NAME[this.required]}. State it using the A1–C2 scale.`) };
            return level >= this.required
              ? { count: 1, note: L(`Tu CV indica ${LEVEL_NAME[level]}.`, `Your CV says ${LEVEL_NAME[level]}.`) }
              : { count: 0, note: L(`La oferta pide ${LEVEL_NAME[this.required]} y tu CV indica ${LEVEL_NAME[level]}. Esto no se arregla redactando: solo cámbialo si tu nivel real es mayor.`, `The job ad asks for ${LEVEL_NAME[this.required]} and your CV says ${LEVEL_NAME[level]}. Rewording will not fix this: only change it if your real level is higher.`) };
          },
        }, mode);
        if (required && (!item.required || required > item.required)) {
          item.required = required;
          item.label = levelLabel(required);
        }
        if (alt && !item.alt) item.alt = alt;
        ids.push(item.id);
        continue;
      }
      const item = note(entry.id, dictItem(entry, surfaceLabel(entry, prepared, span)), modeAt(span));
      if (alt && !item.alt) item.alt = alt;
      ids.push(item.id);
    }

    if (unit.requirement && !eduHit && !ALTERNATIVES_RE.test(low)) {
      for (const term of properTerms(prepared, taken, companyTokens)) {
        const test = phraseTest(term.label);
        ids.push(note('n:' + normalize(term.label), { label: term.label, type: 'name', src: 'name', evaluate: (cv) => ({ count: test(cv.whole) }), test }, mode).id);
      }
    }

    if (unit.requirement) {
      const text = unit.text.replace(BULLET_RE, '').trim();
      requirements.push({ text: text.length > 240 ? text.slice(0, 237) + '…' : text, mode, kw: [...new Set(ids)] });
    }
  }

  // Lo que aparece en el propio título del puesto pesa más.
  where = null;
  if (title) {
    const preparedTitle = prepare(title);
    for (const { entry, span } of findEntries(preparedTitle, dict)) {
      if (entry.type === 'edu' || entry.type === 'soft') continue;
      const id = entry.type === 'lang' ? 'lang:' + entry.id : entry.id;
      if (!found.has(id)) note(id, dictItem(entry, surfaceLabel(entry, preparedTitle, span)), 'must').jdCount = 0;
      const item = found.get(id);
      item.inTitle = true;
      if (item.src === 'dict' && item.type !== 'lang') item.label = surfaceLabel(entry, preparedTitle, span);
    }
  }

  const keywords = [...found.values()].map((k) => {
    const freq = 1 + 0.25 * Math.min(Math.max(k.jdCount - 1, 0), 2);
    const weight = TYPE_WEIGHT[k.type] * MODE_FACTOR[k.mode] * freq * (k.inTitle ? 1.5 : 1);
    return { ...k, weight: Math.round(weight * 100) / 100 };
  });
  keywords.sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label));
  return { keywords, requirements, lang };
}

// ---------------------------------------------------------------------------
// Comprobación en el CV
// ---------------------------------------------------------------------------

/** Nivel con el que el CV declara un idioma: número, null (sin nivel) o undefined (no aparece). */
function cvLanguageLevel(entry, lines) {
  let best;
  for (const line of lines) {
    for (const span of spansOf(entry, line)) {
      const after = line.lower.slice(span[1], span[1] + 45).split(/[,;|·•/]/)[0];
      const before = line.lower.slice(Math.max(0, span[0] - 22), span[0]).split(/[,;|·•/]/).pop();
      const level = languageLevel(after) ?? languageLevel(before);
      if (best === undefined || (level !== null && (best === null || level > best))) best = level;
    }
  }
  return best;
}

/**
 * Idiomas que declara un CV y con qué nivel.
 * @returns {Map<string, number|null>} nombre del idioma → nivel de 1 (A1) a 6 (C2), o null si no lo indica
 */
export function languagesIn(lines, dict) {
  const prepared = lines.filter((l) => l.trim()).map((l) => prepare(l));
  const found = new Map();
  for (const entry of dict) {
    if (entry.type !== 'lang') continue;
    const level = cvLanguageLevel(entry, prepared);
    if (level !== undefined) found.set(ownLabel(entry), level);
  }
  return found;
}

/**
 * Evalúa cada palabra clave en el CV: si aparece, cuántas veces y si lo hace
 * dentro de una frase (y no solo en una lista de habilidades).
 */
export function matchKeywords(keywords, cv) {
  const expand = (text) => text.split('\n').map((l) => [l, ...expandCoordination(l)].join(' ; ')).join('\n');
  const whole = prepare(expand(cv.text));
  const lines = cv.lines.filter((l) => l.trim()).map((l) => ({ ...prepare(l), loose: l.split(/\s+/).length < 6 || isListLike(l) }));
  const sentences = cv.items
    .filter((item) => item.text.split(/\s+/).length >= 6 && !isListLike(item.text))
    .map((item) => prepare(expand(item.text)));
  const context = { whole, experienceMonths: cv.experienceMonths, jobs: cv.jobs, languageLevel: (entry) => cvLanguageLevel(entry, lines) };
  const words = Math.max(cv.words, 1);

  const matched = keywords.map((k) => {
    const result = k.evaluate(context);
    const count = result.count;
    const inContext = Boolean(k.test) && count > 0 && sentences.some((s) => k.test(s) > 0);
    // Relleno: la misma palabra muchas veces en una línea o con una densidad anormal.
    const stuffed = Boolean(k.test) && count >= 4 && (lines.some((l) => k.test(l) >= 4) || (count >= 12 && count / words > 0.04));
    const out = { id: k.id, label: k.label, type: k.type, src: k.src, mode: k.mode, weight: k.weight, found: count > 0, count, inContext, stuffed };
    if (result.note) out.note = result.note;
    if (result.neutral) out.neutral = true;
    if (k.alt) out.alt = k.alt;
    if (k.where) out.where = k.where;
    return out;
  });
  return resolveAlternatives(matched);
}

/** De un grupo de alternativas ("A3 o Sage") solo hace falta una. */
function resolveAlternatives(matched) {
  const groups = new Map();
  for (const k of matched) {
    if (!k.alt) continue;
    if (!groups.has(k.alt)) groups.set(k.alt, []);
    groups.get(k.alt).push(k);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const have = group.find((k) => k.found);
    for (const k of group) {
      if (have && !k.found) {
        k.neutral = true;
        k.note = L(`La oferta lo pide como alternativa a «${have.label}», que ya está en tu CV.`, `The job ad asks for it as an alternative to “${have.label}”, which is already in your CV.`);
      } else if (!have) {
        k.weight = Math.round((k.weight / group.length) * 100) / 100;
        k.note = `${k.note ? k.note + ' ' : ''}${L(`Basta con una de estas: ${group.map((g) => g.label).join(' o ')}.`, `One of these is enough: ${group.map((g) => g.label).join(' or ')}.`)}`;
      }
    }
  }
  return matched;
}

/**
 * Posición de cada palabra clave en cada línea del CV, para poder subrayarlas.
 * @returns {{start: number, end: number, id: string}[][]} una lista de tramos por línea
 */
export function locateKeywords(keywords, lines, dict) {
  const byId = new Map(dict.map((e) => [e.id, e]));
  const finders = [];
  for (const k of keywords) {
    const entry = byId.get(k.id.replace(/^lang:/, ''));
    if (entry) finders.push({ id: k.id, find: (p) => spansOf(entry, p) });
    else if (k.id.startsWith('n:')) {
      const re = new RegExp(`(?<![a-z0-9])${aliasSource(normalize(k.label))}(?![a-z0-9+#])`, 'g');
      finders.push({ id: k.id, find: (p) => [...p.lower.matchAll(re)].map((m) => [m.index, m.index + m[0].length]) });
    }
  }
  return lines.map((line) => {
    const prepared = prepare(line);
    if (prepared.raw.length !== line.length) return []; // caracteres especiales: las posiciones no serían fiables
    const all = [];
    const expansions = expandCoordination(line).map((text) => ({ head: text.split(' ')[0], prepared: prepare(text) }));
    for (const f of finders) {
      const spans = f.find(prepared);
      for (const [start, end] of spans) all.push({ start, end, id: f.id });
      if (spans.length) continue;
      // "visualización y limpieza de datos": se marca la palabra que encabeza la expresión.
      for (const e of expansions) {
        const at = f.find(e.prepared).length ? line.indexOf(e.head) : -1;
        if (at >= 0) all.push({ start: at, end: at + e.head.length, id: f.id });
      }
    }
    all.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
    const kept = [];
    for (const s of all) if (!kept.some((k) => s.start < k.end && k.start < s.end)) kept.push(s);
    return kept.sort((a, b) => a.start - b.start);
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
  const stems = stemSet(whole);
  const present = words.filter((w) => stems.has(stem(w)));
  return Math.round(0.8 * (present.length / words.length) * 100) / 100;
}
