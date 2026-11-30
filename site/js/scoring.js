// Análisis completo de un CV frente a una oferta y cálculo de las puntuaciones.

import { normalize, wordCount, detectLang, clamp } from './textutils.js';
import { parseCv, DATE_RANGE_RE, isListLike } from './cvparse.js';
import { extractJobKeywords, matchKeywords, titleMatch, locateKeywords, prepare } from './keywords.js';
import { findBlanks } from './aitext.js';

/** Cambia cuando cambia la forma de puntuar: dos versiones con motor distinto no son comparables. */
export const ENGINE_VERSION = 5;

export const WEIGHTS = { leg: 0.3, match: 0.5, qual: 0.2 };

const ACTION_PREFIXES = (
  'desarroll lider implement gestion disen crea cree optimi automati anali coordin dirig dirij reduj reduc aument increment ' +
  'mejor lanz lance constru negoci planifi supervis elabor realic realiz ejecut defin establec impuls logr consegu consigu gener ' +
  'capacit resolv migr integr mantuv manten administr control evalu investig redact vend atend organi program valid document ' +
  'colabor prepar monitor ahorr duplic triplic multipli incorpor detect identif formul sintetiz calibr ' +
  'develop led lead manag built build design creat optimiz automat analyz analys coordinat direct increas improv launch ' +
  'negotiat deliver drove driv achiev train mentor migrat maintain research wrote writ sold support architect deploy shipp ' +
  'spearhead execut establish grew grow saved cut boost streamlin overs conduct perform monitor report ensur review provid ' +
  'handl operat process produc secur rais won exceed ran own set made taught coach guid partner present plan organiz initiat ' +
  'introduc transform upgrad expand generat forecast audit test resolv integrat evaluat document collaborat administ valid ' +
  'obtuv alcanc super ampli simplific estandariz factur tramit asesor instal repar configur despleg entren public edit traduj ' +
  'imparti ensen form prob'
).split(' ');

const WEAK_START_RE = /^(responsable de|encargad[oa] de|responsible for|in charge of|duties includ|funciones|tareas|ayud|apoyo a|apoye|helped|assisted|worked on|trabaje en|particip|me encargaba|me ocupaba|tasked with)/;

const CLICHES = [
  'trabajador', 'trabajadora', 'persona responsable', 'muy responsable', 'proactivo', 'proactiva', 'dinamico', 'dinamica',
  'apasionado', 'apasionada', 'perfeccionista', 'con ganas de aprender', 'ganas de trabajar', 'don de gentes', 'buena presencia',
  'orientado a resultados', 'orientada a resultados', 'pensar fuera de la caja', 'polivalente', 'multitarea',
  'hard working', 'hardworking', 'team player', 'go getter', 'self starter', 'detail oriented', 'results driven', 'results oriented',
  'think outside the box', 'passionate', 'synergy', 'dynamic', 'motivated individual', 'highly motivated', 'fast learner',
];

function check(id, title, points, max, status, detail) {
  return { id, title, points: Math.round(points * 10) / 10, max, status, detail };
}

function sumScore(checks) {
  const max = checks.reduce((acc, c) => acc + c.max, 0);
  const points = checks.reduce((acc, c) => acc + c.points, 0);
  return clamp(Math.round((points / max) * 100), 0, 100);
}

// ---------------------------------------------------------------------------
// Legibilidad
// ---------------------------------------------------------------------------

function legibility(cv, meta) {
  const checks = [];
  const chars = cv.text.replace(/\s/g, '').length;
  const perPage = meta.pages ? chars / meta.pages : chars;
  const readable = meta.pages ? perPage >= 200 : chars >= 300;

  checks.push(
    readable
      ? check('text', 'El texto se puede extraer', 25, 25, 'ok', 'Un ATS puede leer el contenido de tu archivo.')
      : check('text', 'El texto no se puede extraer', 0, 25, 'fail',
          'Tu archivo apenas contiene texto legible: probablemente es un escaneo o una imagen exportada. Un ATS lo vería vacío. Vuelve a generarlo desde Word o Google Docs con «Guardar como PDF».')
  );

  if (meta.kind === 'pdf') {
    checks.push(
      meta.columns
        ? check('columns', 'Diseño en varias columnas', 0, 15, 'fail',
            'Muchos ATS leen de izquierda a derecha y mezclan el texto de ambas columnas. Pasa el contenido a una sola columna.')
        : check('columns', 'Diseño en una sola columna', 15, 15, 'ok', 'El orden de lectura es el natural, de arriba abajo.')
    );
  } else {
    checks.push(
      meta.tables > 0
        ? check('columns', 'El documento usa tablas', 7, 15, 'warn',
            `Hay ${meta.tables} tabla(s). Las tablas usadas para maquetar suelen desordenarse al leerlas un ATS; sustitúyelas por texto normal.`)
        : check('columns', 'Sin tablas ni columnas', 15, 15, 'ok', 'El documento no usa tablas para maquetar.')
    );
  }

  const headerHint = meta.kind === 'docx' ? ' Si lo tienes en el encabezado o pie de página del documento, muévelo al cuerpo: muchos ATS no leen esas zonas.' : '';
  checks.push(
    cv.contact.email
      ? check('email', 'Email detectado', 8, 8, 'ok', 'Tu email aparece como texto.')
      : check('email', 'No encuentro tu email', 0, 8, 'fail', 'Escribe el email como texto, no como icono ni enlace oculto.' + headerHint)
  );
  checks.push(
    cv.contact.phone
      ? check('phone', 'Teléfono detectado', 6, 6, 'ok', 'Tu teléfono aparece como texto.')
      : check('phone', 'No encuentro tu teléfono', 0, 6, 'fail', 'Añade el teléfono como texto, con prefijo si optas a ofertas de otro país.' + headerHint)
  );

  const sections = [
    ['experience', 'Experiencia', 10, '«Experiencia profesional» o «Work experience»'],
    ['education', 'Formación', 8, '«Formación» o «Education»'],
    ['skills', 'Habilidades', 7, '«Habilidades» o «Skills»'],
  ];
  for (const [key, name, max, example] of sections) {
    checks.push(
      key in cv.sections
        ? check('sec_' + key, `Sección «${name}» reconocida`, max, max, 'ok', 'El encabezado usa un nombre estándar.')
        : check('sec_' + key, `No reconozco la sección «${name}»`, 0, max, 'fail',
            `Usa un encabezado estándar en su propia línea, por ejemplo ${example}. Los títulos creativos no se clasifican bien.`)
    );
  }

  if (cv.dateRanges >= 2) {
    checks.push(check('dates', 'Fechas reconocibles', 8, 8, 'ok', `He encontrado ${cv.dateRanges} periodos con inicio y fin.`));
  } else if (cv.dateRanges === 1) {
    checks.push(check('dates', 'Pocas fechas reconocibles', 5, 8, 'warn', 'Solo he encontrado un periodo con inicio y fin. Usa siempre el mismo formato, por ejemplo «03/2021 – 06/2023» o «mar 2021 – actualidad».'));
  } else {
    checks.push(check('dates', 'No encuentro fechas de inicio y fin', 0, 8, 'fail', 'Indica cada puesto y cada titulación con su periodo, por ejemplo «03/2021 – 06/2023».'));
  }

  const odd = meta.oddChars || 0;
  if (odd === 0) checks.push(check('chars', 'Sin caracteres extraños', 6, 6, 'ok', 'No hay iconos ni símbolos que se lean como basura.'));
  else if (odd <= 3) checks.push(check('chars', 'Algunos iconos o símbolos ilegibles', 3, 6, 'warn', `Hay ${odd} carácter(es) que un ATS no puede interpretar, normalmente iconos de teléfono, email o redes. Sustitúyelos por texto.`));
  else checks.push(check('chars', 'Iconos o símbolos ilegibles', 0, 6, 'fail', `Hay ${odd} caracteres que un ATS no puede interpretar (iconos, viñetas decorativas o fuentes especiales). Sustitúyelos por texto y viñetas simples.`));

  const images = meta.images || 0;
  if (images <= 1) checks.push(check('graphics', 'Sin gráficos que oculten información', 4, 4, 'ok', images === 1 ? 'Hay una imagen (probablemente tu foto); no afecta a la lectura.' : 'No hay imágenes.'));
  else if (images <= 4) checks.push(check('graphics', 'Varias imágenes', 2, 4, 'warn', `Hay ${images} imágenes. Lo que esté dentro de una imagen (logos, barras de nivel, iconos) no se lee.`));
  else checks.push(check('graphics', 'Muchas imágenes o gráficos', 0, 4, 'fail', `Hay ${images} imágenes. Las barras de nivel, logos e iconos no se leen: exprésalo con texto («Inglés C1», «Excel avanzado»).`));

  const tooLong = meta.pages ? meta.pages > 3 : cv.words > 1500;
  const longish = meta.pages ? meta.pages === 3 : cv.words > 1100;
  if (tooLong) checks.push(check('pages', 'Demasiado largo', 0, 3, 'fail', 'Reduce el CV a un máximo de dos páginas quitando experiencia antigua o poco relacionada con el puesto.'));
  else if (longish) checks.push(check('pages', 'Algo largo', 1.5, 3, 'warn', 'Tres páginas solo se justifican en perfiles muy sénior. Intenta dejarlo en dos.'));
  else checks.push(check('pages', 'Extensión adecuada', 3, 3, 'ok', 'La extensión es razonable.'));

  let score = sumScore(checks);
  if (!readable) score = Math.min(score, 10);
  return { checks, score, readable };
}

// ---------------------------------------------------------------------------
// Calidad del contenido
// ---------------------------------------------------------------------------

function achievementItems(cv) {
  const hasExperience = 'experience' in cv.sections;
  // Sin sección de experiencia reconocida se valoran las secciones de nombre no estándar.
  const excluded = new Set(['education', 'skills', 'languages', 'certifications', 'other', 'summary']);
  if (cv.sectionOfLine.includes('unknown')) excluded.add('header');
  const dateRe = new RegExp(DATE_RANGE_RE.source, 'i');
  return cv.items.filter((item) => {
    if (hasExperience ? !['experience', 'projects'].includes(item.section) : excluded.has(item.section)) return false;
    const words = wordCount(item.text);
    if (words < 6 || isListLike(item.text)) return false;
    if (dateRe.test(item.text) && words <= 14) return false; // cabecera de puesto: "Analista · Empresa · 2019 – 2021"
    return true;
  });
}

function hasNumber(text) {
  const withoutDates = text.replace(new RegExp(DATE_RANGE_RE.source, 'gi'), ' ').replace(/\b(?:19|20)\d{2}\b/g, ' ');
  return /\d/.test(withoutDates);
}

function startsWithAction(text) {
  const norm = normalize(text);
  if (WEAK_START_RE.test(norm)) return false;
  const first = norm.split(/\s+/)[0] || '';
  return ACTION_PREFIXES.some((p) => first.startsWith(p));
}

const short = (text) => (text.length > 170 ? text.slice(0, 167) + '…' : text);

function quality(cv, keywords) {
  const checks = [];
  const examples = { noNumbers: [], weakStart: [], long: [], cliches: [] };
  const items = achievementItems(cv);

  if (items.length < 3) {
    const detail = 'Apenas encuentro frases que expliquen qué hiciste en cada puesto. Añade entre 3 y 5 viñetas por puesto que describan acciones y resultados.';
    checks.push(check('numbers', 'Faltan logros descritos', 0, 35, 'fail', detail));
    checks.push(check('verbs', 'Faltan frases de acción', 0, 25, 'fail', 'Cada viñeta debería empezar por lo que hiciste: «Desarrollé», «Reduje», «Coordiné»…'));
    checks.push(check('bullets', 'Frases de experiencia', 0, 10, 'fail', 'No hay suficientes frases para valorar su longitud.'));
  } else {
    const quantified = items.filter((i) => hasNumber(i.text));
    const ratio = quantified.length / items.length;
    examples.noNumbers = items.filter((i) => !hasNumber(i.text)).slice(0, 5).map((i) => short(i.text));
    const pct = Math.round(ratio * 100);
    checks.push(
      check('numbers', ratio >= 0.35 ? 'Logros con cifras' : 'Pocos logros con cifras', 35 * clamp(ratio / 0.35, 0, 1), 35,
        ratio >= 0.35 ? 'ok' : ratio >= 0.15 ? 'warn' : 'fail',
        `${quantified.length} de ${items.length} frases de experiencia incluyen algún dato medible (${pct} %). El objetivo es que al menos un tercio lleve una cifra: volumen, porcentaje, tiempo, dinero o tamaño de equipo.`)
    );

    const actions = items.filter((i) => startsWithAction(i.text));
    const aRatio = actions.length / items.length;
    examples.weakStart = items.filter((i) => !startsWithAction(i.text)).slice(0, 5).map((i) => short(i.text));
    checks.push(
      check('verbs', aRatio >= 0.5 ? 'Frases que empiezan por la acción' : 'Pocas frases empiezan por la acción', 25 * clamp(aRatio / 0.5, 0, 1), 25,
        aRatio >= 0.5 ? 'ok' : aRatio >= 0.25 ? 'warn' : 'fail',
        `${actions.length} de ${items.length} frases empiezan por un verbo de acción. Evita arranques como «Responsable de» o «Encargado de» y empieza por lo que hiciste.`)
    );

    const longItems = items.filter((i) => wordCount(i.text) > 35);
    const okRatio = 1 - longItems.length / items.length;
    examples.long = longItems.slice(0, 3).map((i) => short(i.text));
    checks.push(
      check('bullets', longItems.length ? 'Algunas frases son demasiado largas' : 'Frases de longitud adecuada', 10 * okRatio, 10,
        longItems.length === 0 ? 'ok' : okRatio >= 0.7 ? 'warn' : 'fail',
        longItems.length ? `${longItems.length} frase(s) superan las 35 palabras. Divídelas en viñetas de una o dos líneas.` : 'Las frases se leen de un vistazo.')
    );
  }

  const w = cv.words;
  let lengthPoints = 15;
  let lengthStatus = 'ok';
  let lengthDetail = `El CV tiene ${w} palabras, dentro del rango habitual (300–1000).`;
  if (w < 300) {
    lengthPoints = 15 * clamp((w - 100) / 200, 0, 1);
    lengthStatus = w < 200 ? 'fail' : 'warn';
    lengthDetail = `El CV tiene solo ${w} palabras. Con tan poco texto es difícil que aparezcan las palabras clave que se buscan; desarrolla más tu experiencia.`;
  } else if (w > 1000) {
    lengthPoints = 15 * clamp(1 - (w - 1000) / 1200, 0.3, 1);
    lengthStatus = w > 1400 ? 'fail' : 'warn';
    lengthDetail = `El CV tiene ${w} palabras. Recorta lo que no aporte a este puesto para que lo importante destaque.`;
  }
  checks.push(check('words', lengthStatus === 'ok' ? 'Cantidad de texto adecuada' : w < 300 ? 'Poco texto' : 'Demasiado texto', lengthPoints, 15, lengthStatus, lengthDetail));

  const norm = ' ' + normalize(cv.text).replace(/\s+/g, ' ') + ' ';
  examples.cliches = CLICHES.filter((c) => norm.includes(' ' + c + ' ') || norm.includes(' ' + c + ',') || norm.includes(' ' + c + '.'));
  const nCliches = examples.cliches.length;
  checks.push(
    check('cliches', nCliches ? 'Adjetivos genéricos' : 'Sin adjetivos genéricos', 15 * clamp(1 - nCliches / 4, 0, 1), 15,
      nCliches === 0 ? 'ok' : nCliches <= 2 ? 'warn' : 'fail',
      nCliches ? `Expresiones como «${examples.cliches.slice(0, 4).join('», «')}» no las busca ningún reclutador. Sustitúyelas por un hecho que lo demuestre.` : 'No abusas de adjetivos vacíos.')
  );

  const stuffed = keywords.filter((k) => k.stuffed);
  const penalty = Math.min(15, stuffed.length * 5);
  checks.push(
    check('stuffing', stuffed.length ? 'Palabras clave repetidas en exceso' : 'Sin repetición artificial de palabras clave', -penalty, 0,
      stuffed.length ? 'fail' : 'ok',
      stuffed.length
        ? `«${stuffed.map((k) => k.label).join('», «')}» aparece demasiadas veces. Repetir una palabra no suma puntos y un reclutador lo detecta enseguida; con dos o tres menciones en contexto basta.`
        : 'Cada palabra clave cuenta una sola vez, así que repetirlas no sube la nota.')
  );

  return { checks, score: sumScore(checks), examples };
}

// ---------------------------------------------------------------------------
// Informe y puntuaciones
// ---------------------------------------------------------------------------

// La oferta no cambia mientras se prueba a editar el CV: se lee una sola vez.
let offerCache = null;
function readOffer(jdText, title, dict) {
  if (!offerCache || offerCache.jdText !== jdText || offerCache.title !== title || offerCache.dict !== dict) {
    offerCache = { jdText, title, dict, value: extractJobKeywords(jdText, title, dict) };
  }
  return offerCache.value;
}

const WEAK_REASON = { numbers: 'sin ninguna cifra', verbs: 'no empieza por una acción', long: 'demasiado larga' };

/**
 * Anotaciones para mostrar el CV «por dentro»: dónde está cada palabra clave,
 * qué frases son mejorables y qué estructura se reconoce.
 * @param {object} input
 * @param {string[]} input.lines líneas del CV
 * @param {object[]} input.keywords palabras clave del informe (report.match.keywords)
 * @param {object[]} input.dict diccionario compilado
 * @param {string[]} [input.ignored] ids de palabras clave descartadas
 */
export function annotateCv({ lines, keywords, dict, ignored = [], now = new Date() }) {
  const cv = parseCv(lines, now);
  const skip = new Set(ignored);
  const located = locateKeywords(keywords.filter((k) => !skip.has(k.id)), lines, dict);

  const weak = [];
  const weakLines = new Set();
  for (const item of achievementItems(cv)) {
    const reasons = [];
    if (!startsWithAction(item.text)) reasons.push('verbs');
    if (wordCount(item.text) > 35) reasons.push('long');
    if (!hasNumber(item.text)) reasons.push('numbers');
    if (!reasons.length) continue;
    weak.push({ line: item.lines[0], lines: item.lines, text: short(item.text), reasons: reasons.map((r) => WEAK_REASON[r]) });
    item.lines.forEach((i) => weakLines.add(i));
  }
  weak.sort((a, b) => b.reasons.length - a.reasons.length || a.line - b.line);

  const blanks = findBlanks(lines);
  const clicheRe = new RegExp(`(?<![a-z0-9])(?:${CLICHES.map((c) => c.replace(/ /g, '\\s+')).join('|')})(?![a-z0-9])`, 'g');
  const annotated = lines.map((text, i) => {
    const spans = located[i].map((s) => ({ ...s, kind: 'kw' }));
    const prepared = prepare(text);
    if (prepared.raw.length === text.length) {
      for (const m of prepared.lower.matchAll(clicheRe)) {
        const span = { start: m.index, end: m.index + m[0].length, kind: 'cliche' };
        if (!spans.some((s) => span.start < s.end && s.start < span.end)) spans.push(span);
      }
    }
    // Un hueco sin rellenar manda sobre cualquier otra marca que caiga dentro.
    const holes = blanks.filter((b) => b.line === i);
    const kept = spans.filter((s) => !holes.some((b) => s.start < b.end && b.start < s.end));
    kept.push(...holes.map((b) => ({ start: b.start, end: b.end, kind: 'blank' })));
    kept.sort((a, b) => a.start - b.start);
    return { text, heading: cv.headingOfLine[i] || null, weak: weakLines.has(i), spans: kept };
  });

  return {
    lines: annotated,
    weak,
    blanks,
    structure: { ...cv.contact, sections: Object.keys(cv.sections), dateRanges: cv.dateRanges, experienceMonths: cv.experienceMonths, words: cv.words },
  };
}

/**
 * @param {object} input
 * @param {string[]} input.lines líneas del CV en orden de lectura
 * @param {object} input.meta datos del archivo: kind, pages, columns, images, tables, oddChars, fileName
 * @param {string} input.jdText texto de la oferta
 * @param {string} input.title título del puesto
 * @param {object[]} input.dict diccionario compilado con compileDict
 * @param {Date} [input.now] fecha que se toma como «actualidad» al sumar la experiencia
 * @param {boolean} [input.generic] true si `jdText` no es una oferta sino la lista de lo que suele pedirse para el puesto
 */
export function analyze({ lines, meta, jdText, title, dict, now = new Date(), generic = false }) {
  const cv = parseCv(lines, now);
  const leg = legibility(cv, meta);
  const jd = readOffer(jdText, title, dict);
  const keywords = matchKeywords(jd.keywords, cv);
  const qual = quality(cv, keywords);
  const cvLang = detectLang(cv.text);

  const notices = [];
  if (!leg.readable) {
    notices.push('No he podido leer texto suficiente en tu archivo, así que el encaje y el contenido no se pueden valorar todavía.');
  }
  if (!generic && cvLang && jd.lang && cvLang !== jd.lang) {
    const name = { es: 'español', en: 'inglés' };
    notices.push(`Tu CV está en ${name[cvLang]} y la oferta en ${name[jd.lang]}. Los ATS buscan las palabras tal como aparecen en la oferta: conviene presentar el CV en el mismo idioma.`);
  }
  if (meta.pasted) {
    notices.push('Has pegado el texto de tu CV, así que no se ha podido comprobar el formato del archivo (columnas, tablas, imágenes). Cuando lo tengas en PDF o Word, súbelo para revisarlo también.');
  }
  if (generic) {
    if (!keywords.length) notices.push('No he reconocido nada concreto en la lista del puesto, así que el encaje no se puede medir. Escribe lo que suele pedirse, una cosa por línea.');
  } else if (wordCount(jdText) < 60) {
    notices.push('La oferta que has pegado es muy corta. Pega el texto completo (funciones y requisitos) para que el encaje sea fiable.');
  } else if (keywords.length < 5) {
    notices.push('He encontrado muy pocas palabras clave en la oferta, así que el encaje es poco fiable.');
  }

  return {
    engine: ENGINE_VERSION,
    ...(generic ? { generic: true } : {}),
    date: new Date().toISOString(),
    fileName: meta.fileName || '',
    kind: meta.kind,
    meta: { kind: meta.kind, pages: meta.pages ?? null, columns: Boolean(meta.columns), images: meta.images || 0, tables: meta.tables || 0, oddChars: meta.oddChars || 0 },
    words: cv.words,
    readable: leg.readable,
    notices,
    leg: { checks: leg.checks, score: leg.score },
    qual: { checks: qual.checks, score: qual.score, examples: qual.examples },
    match: { keywords, requirements: jd.requirements, title: title ? titleMatch(title, cv) : null },
  };
}

/**
 * Palabras clave que conviene ver dentro de una frase y no solo en una lista.
 * Quedan fuera idiomas, titulaciones y códigos cortos como «B2» o «S3».
 */
export function needsContext(keyword) {
  if (['tool', 'hard', 'cert'].includes(keyword.type)) return true;
  return keyword.type === 'name' && keyword.label.length > 3;
}

/**
 * Puntuaciones de un informe. Se calculan aparte para poder ignorar palabras
 * clave después sin volver a leer el CV.
 */
export function computeScores(report, ignored = []) {
  const skip = new Set(ignored);
  const active = report.match.keywords.filter((k) => !skip.has(k.id) && !k.neutral);
  const totalWeight = active.reduce((acc, k) => acc + k.weight, 0);
  const foundWeight = active.filter((k) => k.found).reduce((acc, k) => acc + k.weight, 0);
  const coverage = totalWeight ? foundWeight / totalWeight : 0;

  const contextual = active.filter((k) => k.found && needsContext(k));
  const context = contextual.length ? contextual.filter((k) => k.inContext).length / contextual.length : 0;

  const title = report.match.title;
  let match = title === null || title === undefined
    ? 0.88 * coverage + 0.12 * context
    : 0.75 * coverage + 0.15 * title + 0.1 * context;
  match = Math.round(match * 100);

  let qual = report.qual.score;
  if (!report.readable) {
    match = 0;
    qual = 0;
  }
  const leg = report.leg.score;
  const total = Math.round(WEIGHTS.leg * leg + WEIGHTS.match * match + WEIGHTS.qual * qual);
  return {
    total, leg, match, qual,
    coverage: Math.round(coverage * 100),
    context: Math.round(context * 100),
    found: active.filter((k) => k.found).length,
    keywords: active.length,
  };
}

/** Requisito que es un hecho (idioma, años, titulación) y no se resuelve redactando mejor. */
export function isFactGap(keyword) {
  return keyword.type === 'exp' || keyword.type === 'edu' || (keyword.type === 'lang' && /pide|nivel/.test(keyword.note || ''));
}

const GROUP_OF_ANSWER = { yes: 'have', some: 'partial', no: 'lack' };

/**
 * Reparte lo que la oferta pide y el CV no dice según lo que la persona declara tener,
 * y calcula hasta dónde puede llegar la nota sin añadir nada que no sea verdad.
 * @param {object} report informe de analyze()
 * @param {string[]} [ignored] palabras clave descartadas
 * @param {Object<string, 'yes'|'some'|'no'>} [answers] respuesta por id de palabra clave
 * @returns {{have: object[], partial: object[], lack: object[], pending: object[],
 *            current: number, reflect: number, ceiling: number, ceilingMax: number}}
 *   `reflect` es la nota al reflejar lo que sí se tiene; `ceiling`, el máximo con formato y
 *   redacción perfectos; `ceilingMax`, ese máximo si además se tuviera todo lo que está sin responder.
 */
export function honestPlan(report, ignored = [], answers = {}) {
  const skip = new Set(ignored);
  const groups = { have: [], partial: [], lack: [], pending: [] };
  const missing = report.match.keywords.filter((k) => !skip.has(k.id) && !k.neutral && !k.found).sort((a, b) => b.weight - a.weight);
  for (const k of missing) groups[GROUP_OF_ANSWER[answers[k.id]] || 'pending'].push(k);

  const ids = (list) => new Set(list.map((k) => k.id));
  const reflected = (shown, inSentence) => ({
    ...report,
    match: { ...report.match, keywords: report.match.keywords.map((k) => (shown.has(k.id) ? { ...k, found: true, inContext: k.inContext || inSentence.has(k.id) } : k)) },
  });
  // Lo que se tiene a medias irá en habilidades o formación, no dentro de un logro.
  const sure = reflected(ids([...groups.have, ...groups.partial]), ids(groups.have));
  const everything = reflected(ids([...groups.have, ...groups.partial, ...groups.pending]), ids([...groups.have, ...groups.pending]));
  const top = (r) => (report.readable ? Math.round(WEIGHTS.leg * 100 + WEIGHTS.match * computeScores(r, ignored).match + WEIGHTS.qual * 100) : 0);
  return {
    ...groups,
    current: computeScores(report, ignored).total,
    reflect: computeScores(sure, ignored).total,
    reflectMax: computeScores(everything, ignored).total,
    ceiling: top(sure),
    ceilingMax: top(everything),
  };
}

/**
 * Las acciones que más puntos darían, de mayor a menor ganancia. Solo cuenta como
 * mejora lo que la persona tiene de verdad; lo que no tiene se devuelve aparte.
 * @returns {{steps: {id: string, tab: string, title: string, detail: string, gain: number, upTo?: boolean}[], lack: object[], plan: object}}
 */
export function nextSteps(report, ignored = [], answers = {}) {
  const plan = honestPlan(report, ignored, answers);
  const steps = [];
  if (!report.readable) {
    const text = report.leg.checks.find((c) => c.id === 'text');
    return { steps: [{ id: 'text', tab: 'review', title: text.title, detail: text.detail, gain: 0 }], lack: [], plan };
  }
  const names = (list) => list.slice(0, 5).map((k) => k.label).join(', ') + (list.length > 5 ? '…' : '');

  if (plan.pending.length) {
    steps.push({
      id: 'answers', tab: 'guide', upTo: true, gain: plan.reflectMax - plan.reflect,
      title: `Dinos si tienes de verdad ${plan.pending.length === 1 ? '1 cosa' : `${plan.pending.length} cosas`} que ${report.generic ? (plan.pending.length === 1 ? 'suele pedirse' : 'suelen pedirse') : 'pide la oferta'}`,
      detail: `${names(plan.pending)}. Tu CV no las menciona. Solo cuentan como mejora las que tengas.`,
    });
  }
  const own = [...plan.have, ...plan.partial];
  if (own.length) {
    steps.push({
      id: 'skills', tab: 'guide', gain: plan.reflect - plan.current,
      title: own.length === 1 ? 'Refleja en tu CV lo que tienes y no dice' : `Refleja en tu CV las ${own.length} cosas que tienes y no dice`,
      detail: `${names(own)}. Con el término ${report.generic ? 'habitual en las ofertas' : 'de la oferta'} y, si puedes, dentro de una frase que cuente dónde lo usaste.`,
    });
  }

  const fromChecks = (checks, weight, tab) => {
    for (const c of checks) {
      if (c.status === 'ok') continue;
      const lost = c.max ? c.max - c.points : -c.points;
      steps.push({ id: c.id, tab, title: c.title, detail: c.detail, gain: Math.round(weight * lost) });
    }
  };
  fromChecks(report.leg.checks, WEIGHTS.leg, 'review');
  fromChecks(report.qual.checks, WEIGHTS.qual, 'review');

  steps.sort((a, b) => (b.id === 'answers') - (a.id === 'answers') || b.gain - a.gain);
  return { steps: steps.filter((s) => s.gain >= 1 || s.id === 'answers').slice(0, 3), lack: plan.lack, plan };
}

/** Prioridad de una palabra clave para mostrarla y ordenar los prompts. */
export function priority(keyword) {
  if (keyword.weight >= 3.6) return 'alta';
  if (keyword.weight >= 2) return 'media';
  return 'baja';
}
