// Análisis completo de un CV frente a una oferta y cálculo de las puntuaciones.

import { normalize, wordCount, detectLang, clamp } from './textutils.js';
import { parseCv, DATE_RANGE_RE, isListLike } from './cvparse.js';
import { extractJobKeywords, matchKeywords, titleMatch, locateKeywords, prepare } from './keywords.js';
import { findBlanks } from './aitext.js';
import { L, getLang } from './i18n.js';

/** Cambia cuando cambia la forma de puntuar: dos versiones con motor distinto no son comparables. */
export const ENGINE_VERSION = 10;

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
  'proactive', 'eager to learn', 'quick learner', 'works well under pressure', 'excellent communication skills',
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
      ? check('text', L('El texto se puede extraer', 'The text can be extracted'), 25, 25, 'ok', L('Un ATS puede leer el contenido de tu archivo.', 'An ATS can read the content of your file.'))
      : check('text', L('El texto no se puede extraer', 'The text cannot be extracted'), 0, 25, 'fail',
          L('Tu archivo apenas contiene texto legible: probablemente es un escaneo o una imagen exportada. Un ATS lo vería vacío. Vuelve a generarlo desde Word o Google Docs con «Guardar como PDF».',
            'Your file has almost no readable text: it is probably a scan or an exported image. An ATS would see it as empty. Create it again from Word or Google Docs with “Save as PDF”.'))
  );

  if (meta.kind === 'pdf') {
    checks.push(
      meta.columns
        ? check('columns', L('Diseño en varias columnas', 'Multi-column layout'), 0, 15, 'fail',
            L('Muchos ATS leen de izquierda a derecha y mezclan el texto de ambas columnas. Pasa el contenido a una sola columna.',
              'Many ATS read from left to right and mix the text of both columns. Move the content into a single column.'))
        : meta.tables > 0
          ? check('columns', L(meta.tables === 1 ? 'Hay una tabla' : 'Hay tablas', meta.tables === 1 ? 'There is a table' : 'There are tables'), 7, 15, 'warn',
              L(`He encontrado ${meta.tables === 1 ? 'un bloque de texto colocado' : `${meta.tables} bloques de texto colocados`} en celdas, como una tabla. Un ATS las lee fila a fila y mezcla lo que hay en cada celda: fechas partidas, puestos pegados a sus descripciones. Pásalo a texto normal, una cosa debajo de otra.`,
                `I found ${meta.tables === 1 ? 'a block of text laid out' : `${meta.tables} blocks of text laid out`} in cells, like a table. An ATS reads tables row by row and mixes what is in each cell: split dates, job titles stuck to their descriptions. Turn it into plain text, one thing below another.`))
          : check('columns', L('Diseño en una sola columna', 'Single-column layout'), 15, 15, 'ok', L('El orden de lectura es el natural, de arriba abajo.', 'The reading order is the natural one, from top to bottom.'))
    );
  } else {
    checks.push(
      meta.tables > 0
        ? check('columns', L('El documento usa tablas', 'The document uses tables'), 7, 15, 'warn',
            L(`Hay ${meta.tables} tabla(s). Las tablas usadas para maquetar suelen desordenarse al leerlas un ATS; sustitúyelas por texto normal.`,
              `There ${meta.tables === 1 ? 'is 1 table' : `are ${meta.tables} tables`}. Tables used for layout often get scrambled when an ATS reads them; replace them with plain text.`))
        : check('columns', L('Sin tablas ni columnas', 'No tables or columns'), 15, 15, 'ok', L('El documento no usa tablas para maquetar.', 'The document does not use tables for layout.'))
    );
  }

  const headerHint = meta.kind === 'docx' ? L(' Si lo tienes en el encabezado o pie de página del documento, muévelo al cuerpo: muchos ATS no leen esas zonas.', ' If it is in the header or footer of the document, move it to the body: many ATS do not read those areas.') : '';
  checks.push(
    cv.contact.email
      ? check('email', L('Email detectado', 'Email found'), 8, 8, 'ok', L('Tu email aparece como texto.', 'Your email appears as text.'))
      : check('email', L('No encuentro tu email', 'I cannot find your email'), 0, 8, 'fail', L('Escribe el email como texto, no como icono ni enlace oculto.', 'Write your email as text, not as an icon or a hidden link.') + headerHint)
  );
  checks.push(
    cv.contact.phone
      ? check('phone', L('Teléfono detectado', 'Phone number found'), 6, 6, 'ok', L('Tu teléfono aparece como texto.', 'Your phone number appears as text.'))
      : check('phone', L('No encuentro tu teléfono', 'I cannot find your phone number'), 0, 6, 'fail', L('Añade el teléfono como texto, con prefijo si optas a ofertas de otro país.', 'Add your phone number as text, with the country code if you apply to jobs abroad.') + headerHint)
  );

  const sections = [
    ['experience', L('Experiencia', 'Experience'), 10, L('«Experiencia profesional» o «Work experience»', '“Work experience” or “Professional experience”')],
    ['education', L('Formación', 'Education'), 8, L('«Formación» o «Education»', '“Education”')],
    ['skills', L('Habilidades', 'Skills'), 7, L('«Habilidades» o «Skills»', '“Skills”')],
  ];
  for (const [key, name, max, example] of sections) {
    checks.push(
      key in cv.sections
        ? check('sec_' + key, L(`Sección «${name}» reconocida`, `“${name}” section recognised`), max, max, 'ok', L('El encabezado usa un nombre estándar.', 'The heading uses a standard name.'))
        : check('sec_' + key, L(`No reconozco la sección «${name}»`, `I cannot find the “${name}” section`), 0, max, 'fail',
            L(`Usa un encabezado estándar en su propia línea, por ejemplo ${example}. Los títulos creativos no se clasifican bien.`,
              `Use a standard heading on its own line, for example ${example}. Creative headings are not classified well.`))
    );
  }

  if (cv.dateRanges >= 2) {
    checks.push(check('dates', L('Fechas reconocibles', 'Dates recognised'), 8, 8, 'ok', L(`He encontrado ${cv.dateRanges} periodos con inicio y fin.`, `I found ${cv.dateRanges} periods with a start and an end.`)));
  } else if (cv.dateRanges === 1) {
    checks.push(check('dates', L('Pocas fechas reconocibles', 'Few dates recognised'), 5, 8, 'warn', L('Solo he encontrado un periodo con inicio y fin. Usa siempre el mismo formato, por ejemplo «03/2021 – 06/2023» o «mar 2021 – actualidad».', 'I only found one period with a start and an end. Always use the same format, for example “03/2021 – 06/2023” or “Mar 2021 – Present”.')));
  } else {
    checks.push(check('dates', L('No encuentro fechas de inicio y fin', 'I cannot find start and end dates'), 0, 8, 'fail', L('Indica cada puesto y cada titulación con su periodo, por ejemplo «03/2021 – 06/2023».', 'Give each job and each qualification its period, for example “03/2021 – 06/2023”.')));
  }

  const odd = meta.oddChars || 0;
  const spaced = cv.spaced || [];
  if (spaced.length) {
    // Los títulos con las letras separadas se leen letra a letra: es el mismo problema que un símbolo ilegible.
    const sample = spaced[0].length > 34 ? `${spaced[0].slice(0, 32)}…` : spaced[0];
    checks.push(check('chars', L(spaced.length === 1 ? 'Un título con las letras separadas' : 'Títulos con las letras separadas', spaced.length === 1 ? 'A heading with spaced-out letters' : 'Headings with spaced-out letters'), odd > 3 ? 0 : 3, 6, odd > 3 ? 'fail' : 'warn',
      L(`Una máquina lee «${sample}» letra a letra y no reconoce la palabra${spaced.length > 1 ? ` (pasa en ${spaced.length} líneas)` : ''}. Es un efecto de diseño habitual en plantillas: quita el espaciado entre letras o escribe el título normal.${odd ? ` Además hay ${odd} carácter(es) que no se pueden interpretar.` : ''}`,
        `A machine reads “${sample}” letter by letter and does not recognise the word${spaced.length > 1 ? ` (it happens on ${spaced.length} lines)` : ''}. It is a common design effect in templates: remove the letter spacing or type the heading normally.${odd ? ` There ${odd === 1 ? 'is also 1 character' : `are also ${odd} characters`} that cannot be interpreted.` : ''}`)));
  } else if (odd === 0) checks.push(check('chars', L('Sin caracteres extraños', 'No odd characters'), 6, 6, 'ok', L('No hay iconos ni símbolos que se lean como basura.', 'There are no icons or symbols that read as garbage.')));
  else if (odd <= 3) checks.push(check('chars', L('Algunos iconos o símbolos ilegibles', 'Some unreadable icons or symbols'), 3, 6, 'warn', L(`Hay ${odd} carácter(es) que un ATS no puede interpretar, normalmente iconos de teléfono, email o redes. Sustitúyelos por texto.`, `There ${odd === 1 ? 'is 1 character' : `are ${odd} characters`} an ATS cannot interpret, usually phone, email or social media icons. Replace them with text.`)));
  else checks.push(check('chars', L('Iconos o símbolos ilegibles', 'Unreadable icons or symbols'), 0, 6, 'fail', L(`Hay ${odd} caracteres que un ATS no puede interpretar (iconos, viñetas decorativas o fuentes especiales). Sustitúyelos por texto y viñetas simples.`, `There are ${odd} characters an ATS cannot interpret (icons, decorative bullets or special fonts). Replace them with text and simple bullets.`)));

  const images = meta.images || 0;
  if (images <= 1) checks.push(check('graphics', L('Sin gráficos que oculten información', 'No graphics hiding information'), 4, 4, 'ok', images === 1 ? L('Hay una imagen (probablemente tu foto); no afecta a la lectura.', 'There is one image (probably your photo); it does not affect reading.') : L('No hay imágenes.', 'There are no images.')));
  else if (images <= 4) checks.push(check('graphics', L('Varias imágenes', 'Several images'), 2, 4, 'warn', L(`Hay ${images} imágenes. Lo que esté dentro de una imagen (logos, barras de nivel, iconos) no se lee.`, `There are ${images} images. Anything inside an image (logos, level bars, icons) is not read.`)));
  else checks.push(check('graphics', L('Muchas imágenes o gráficos', 'Many images or graphics'), 0, 4, 'fail', L(`Hay ${images} imágenes. Las barras de nivel, logos e iconos no se leen: exprésalo con texto («Inglés C1», «Excel avanzado»).`, `There are ${images} images. Level bars, logos and icons are not read: say it with text (“Spanish C1”, “Advanced Excel”).`)));

  const tooLong = meta.pages ? meta.pages > 3 : cv.words > 1500;
  const longish = meta.pages ? meta.pages === 3 : cv.words > 1100;
  if (tooLong) checks.push(check('pages', L('Demasiado largo', 'Too long'), 0, 3, 'fail', L('Reduce el CV a un máximo de dos páginas quitando experiencia antigua o poco relacionada con el puesto.', 'Cut the CV down to two pages at most by removing old experience or experience unrelated to the job.')));
  else if (longish) checks.push(check('pages', L('Algo largo', 'A bit long'), 1.5, 3, 'warn', L('Tres páginas solo se justifican en perfiles muy sénior. Intenta dejarlo en dos.', 'Three pages are only justified for very senior profiles. Try to keep it to two.')));
  else checks.push(check('pages', L('Extensión adecuada', 'Suitable length'), 3, 3, 'ok', L('La extensión es razonable.', 'The length is reasonable.')));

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
    const detail = L('Apenas encuentro frases que expliquen qué hiciste en cada puesto. Añade entre 3 y 5 viñetas por puesto que describan acciones y resultados.', 'I can hardly find sentences explaining what you did in each job. Add 3 to 5 bullet points per job describing actions and results.');
    checks.push(check('numbers', L('Faltan logros descritos', 'Achievements are missing'), 0, 35, 'fail', detail));
    checks.push(check('verbs', L('Faltan frases de acción', 'Action sentences are missing'), 0, 25, 'fail', L('Cada viñeta debería empezar por lo que hiciste: «Desarrollé», «Reduje», «Coordiné»…', 'Each bullet point should start with what you did: “Developed”, “Reduced”, “Coordinated”…')));
    checks.push(check('bullets', L('Frases de experiencia', 'Experience sentences'), 0, 10, 'fail', L('No hay suficientes frases para valorar su longitud.', 'There are not enough sentences to assess their length.')));
  } else {
    const quantified = items.filter((i) => hasNumber(i.text));
    const ratio = quantified.length / items.length;
    examples.noNumbers = items.filter((i) => !hasNumber(i.text)).slice(0, 5).map((i) => short(i.text));
    const pct = Math.round(ratio * 100);
    checks.push(
      check('numbers', ratio >= 0.35 ? L('Logros con cifras', 'Achievements with figures') : L('Pocos logros con cifras', 'Few achievements with figures'), 35 * clamp(ratio / 0.35, 0, 1), 35,
        ratio >= 0.35 ? 'ok' : ratio >= 0.15 ? 'warn' : 'fail',
        L(`${quantified.length} de ${items.length} frases de experiencia incluyen algún dato medible (${pct} %). El objetivo es que al menos un tercio lleve una cifra: volumen, porcentaje, tiempo, dinero o tamaño de equipo.`,
          `${quantified.length} of ${items.length} experience sentences include something measurable (${pct}%). Aim for at least a third to carry a figure: volume, percentage, time, money or team size.`))
    );

    const actions = items.filter((i) => startsWithAction(i.text));
    const aRatio = actions.length / items.length;
    examples.weakStart = items.filter((i) => !startsWithAction(i.text)).slice(0, 5).map((i) => short(i.text));
    checks.push(
      check('verbs', aRatio >= 0.5 ? L('Frases que empiezan por la acción', 'Sentences that start with the action') : L('Pocas frases empiezan por la acción', 'Few sentences start with the action'), 25 * clamp(aRatio / 0.5, 0, 1), 25,
        aRatio >= 0.5 ? 'ok' : aRatio >= 0.25 ? 'warn' : 'fail',
        L(`${actions.length} de ${items.length} frases empiezan por un verbo de acción. Evita arranques como «Responsable de» o «Encargado de» y empieza por lo que hiciste.`,
          `${actions.length} of ${items.length} sentences start with an action verb. Avoid openings such as “Responsible for” or “In charge of” and start with what you did.`))
    );

    const longItems = items.filter((i) => wordCount(i.text) > 35);
    const okRatio = 1 - longItems.length / items.length;
    examples.long = longItems.slice(0, 3).map((i) => short(i.text));
    checks.push(
      check('bullets', longItems.length ? L('Algunas frases son demasiado largas', 'Some sentences are too long') : L('Frases de longitud adecuada', 'Sentences of a suitable length'), 10 * okRatio, 10,
        longItems.length === 0 ? 'ok' : okRatio >= 0.7 ? 'warn' : 'fail',
        longItems.length
          ? L(`${longItems.length} frase(s) superan las 35 palabras. Divídelas en viñetas de una o dos líneas.`, `${longItems.length === 1 ? '1 sentence is' : `${longItems.length} sentences are`} longer than 35 words. Split them into bullet points of one or two lines.`)
          : L('Las frases se leen de un vistazo.', 'The sentences can be read at a glance.'))
    );
  }

  const w = cv.words;
  let lengthPoints = 15;
  let lengthStatus = 'ok';
  let lengthDetail = L(`El CV tiene ${w} palabras, dentro del rango habitual (300–1000).`, `The CV has ${w} words, within the usual range (300–1000).`);
  if (w < 300) {
    lengthPoints = 15 * clamp((w - 100) / 200, 0, 1);
    lengthStatus = w < 200 ? 'fail' : 'warn';
    lengthDetail = L(`El CV tiene solo ${w} palabras. Con tan poco texto es difícil que aparezcan las palabras clave que se buscan; desarrolla más tu experiencia.`, `The CV has only ${w} words. With so little text the keywords being searched for are unlikely to appear; say more about your experience.`);
  } else if (w > 1000) {
    lengthPoints = 15 * clamp(1 - (w - 1000) / 1200, 0.3, 1);
    lengthStatus = w > 1400 ? 'fail' : 'warn';
    lengthDetail = L(`El CV tiene ${w} palabras. Recorta lo que no aporte a este puesto para que lo importante destaque.`, `The CV has ${w} words. Cut whatever adds nothing for this job so that what matters stands out.`);
  }
  checks.push(check('words', lengthStatus === 'ok' ? L('Cantidad de texto adecuada', 'Suitable amount of text') : w < 300 ? L('Poco texto', 'Too little text') : L('Demasiado texto', 'Too much text'), lengthPoints, 15, lengthStatus, lengthDetail));

  const norm = ' ' + normalize(cv.text).replace(/\s+/g, ' ') + ' ';
  examples.cliches = CLICHES.filter((c) => norm.includes(' ' + c + ' ') || norm.includes(' ' + c + ',') || norm.includes(' ' + c + '.'));
  const nCliches = examples.cliches.length;
  checks.push(
    check('cliches', nCliches ? L('Adjetivos genéricos', 'Generic adjectives') : L('Sin adjetivos genéricos', 'No generic adjectives'), 15 * clamp(1 - nCliches / 4, 0, 1), 15,
      nCliches === 0 ? 'ok' : nCliches <= 2 ? 'warn' : 'fail',
      nCliches
        ? L(`Expresiones como «${examples.cliches.slice(0, 4).join('», «')}» no las busca ningún reclutador. Sustitúyelas por un hecho que lo demuestre.`, `No recruiter searches for expressions such as “${examples.cliches.slice(0, 4).join('”, “')}”. Replace them with a fact that proves it.`)
        : L('No abusas de adjetivos vacíos.', 'You do not overuse empty adjectives.'))
  );

  const stuffed = keywords.filter((k) => k.stuffed);
  const penalty = Math.min(15, stuffed.length * 5);
  checks.push(
    check('stuffing', stuffed.length ? L('Palabras clave repetidas en exceso', 'Keywords repeated too often') : L('Sin repetición artificial de palabras clave', 'No artificial keyword repetition'), -penalty, 0,
      stuffed.length ? 'fail' : 'ok',
      stuffed.length
        ? L(`«${stuffed.map((k) => k.label).join('», «')}» aparece demasiadas veces. Repetir una palabra no suma puntos y un reclutador lo detecta enseguida; con dos o tres menciones en contexto basta.`,
            `“${stuffed.map((k) => k.label).join('”, “')}” ${stuffed.length === 1 ? 'appears' : 'appear'} too many times. Repeating a word earns no points and a recruiter spots it at once; two or three mentions in context are enough.`)
        : L('Cada palabra clave cuenta una sola vez, así que repetirlas no sube la nota.', 'Each keyword counts only once, so repeating them does not raise the score.'))
  );

  return { checks, score: sumScore(checks), examples };
}

// ---------------------------------------------------------------------------
// Informe y puntuaciones
// ---------------------------------------------------------------------------

// La oferta no cambia mientras se prueba a editar el CV: se lee una sola vez.
let offerCache = null;
function readOffer(jdText, title, dict) {
  if (!offerCache || offerCache.jdText !== jdText || offerCache.title !== title || offerCache.dict !== dict || offerCache.lang !== getLang()) {
    offerCache = { jdText, title, dict, lang: getLang(), value: extractJobKeywords(jdText, title, dict) };
  }
  return offerCache.value;
}

const weakReason = (id) => ({
  numbers: L('sin ninguna cifra', 'no figures'),
  verbs: L('no empieza por una acción', 'does not start with an action'),
  long: L('demasiado larga', 'too long'),
})[id];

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
    weak.push({ line: item.lines[0], lines: item.lines, text: short(item.text), reasons: reasons.map(weakReason) });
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
    notices.push(L('No he podido leer texto suficiente en tu archivo, así que el encaje y el contenido no se pueden valorar todavía.', 'I could not read enough text in your file, so the match and the content cannot be assessed yet.'));
  }
  if (!generic && cvLang && jd.lang && cvLang !== jd.lang) {
    const name = { es: L('español', 'Spanish'), en: L('inglés', 'English') };
    notices.push(L(`Tu CV está en ${name[cvLang]} y la oferta en ${name[jd.lang]}. Los ATS buscan las palabras tal como aparecen en la oferta: conviene presentar el CV en el mismo idioma.`,
      `Your CV is in ${name[cvLang]} and the job ad in ${name[jd.lang]}. ATS look for the words exactly as they appear in the ad: it is best to send the CV in the same language.`));
  }
  if (meta.pasted) {
    notices.push(L('Has pegado el texto de tu CV, así que no se ha podido comprobar el formato del archivo (columnas, tablas, imágenes). Cuando lo tengas en PDF o Word, súbelo para revisarlo también.', 'You pasted the text of your CV, so the file format (columns, tables, images) could not be checked. When you have it as a PDF or Word file, upload it to check that too.'));
  }
  if (generic) {
    if (!keywords.length) notices.push(L('No he reconocido nada concreto en la lista del puesto, así que el encaje no se puede medir. Escribe lo que suele pedirse, una cosa por línea.', 'I did not recognise anything specific in the list for this role, so the match cannot be measured. Write what is usually required, one thing per line.'));
  } else if (wordCount(jdText) < 60) {
    notices.push(L('La oferta que has pegado es muy corta. Pega el texto completo (funciones y requisitos) para que el encaje sea fiable.', 'The job ad you pasted is very short. Paste the full text (duties and requirements) so that the match is reliable.'));
  } else if (keywords.length < 5) {
    notices.push(L('He encontrado muy pocas palabras clave en la oferta, así que el encaje es poco fiable.', 'I found very few keywords in the job ad, so the match is not very reliable.'));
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
  return keyword.type === 'exp' || keyword.type === 'edu' || (keyword.type === 'lang' && /pide|nivel|asks for/.test(keyword.note || ''));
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
      title: L(`Dinos si tienes de verdad ${plan.pending.length === 1 ? '1 cosa' : `${plan.pending.length} cosas`} que ${report.generic ? (plan.pending.length === 1 ? 'suele pedirse' : 'suelen pedirse') : 'pide la oferta'}`,
        `Tell us whether you really have ${plan.pending.length === 1 ? '1 thing' : `${plan.pending.length} things`} ${report.generic ? 'usually required' : 'the job ad asks for'}`),
      detail: L(`${names(plan.pending)}. Tu CV no las menciona. Solo cuentan como mejora las que tengas.`, `${names(plan.pending)}. Your CV does not mention ${plan.pending.length === 1 ? 'it' : 'them'}. Only what you really have counts as an improvement.`),
    });
  }
  const own = [...plan.have, ...plan.partial];
  if (own.length) {
    steps.push({
      id: 'skills', tab: 'guide', gain: plan.reflect - plan.current,
      title: own.length === 1 ? L('Refleja en tu CV lo que tienes y no dice', 'Show in your CV what you have and it does not say') : L(`Refleja en tu CV las ${own.length} cosas que tienes y no dice`, `Show in your CV the ${own.length} things you have and it does not say`),
      detail: L(`${names(own)}. Con el término ${report.generic ? 'habitual en las ofertas' : 'de la oferta'} y, si puedes, dentro de una frase que cuente dónde lo usaste.`,
        `${names(own)}. Use the wording ${report.generic ? 'job ads usually use' : 'of the job ad'} and, if you can, put it in a sentence that says where you used it.`),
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

/**
 * A qué puestos se parece más un CV: cuánto cubre de lo que suele pedirse para cada uno.
 * Pesa más lo que piden casi todas las ofertas que lo que solo valoran muchas.
 * @param {string[]} lines líneas del CV
 * @param {{name: string, must: string[], nice: string[]}[]} roles puestos de data/roles.txt
 * @param {(role: object) => string} profileOf texto de la lista de cada puesto
 * @returns {{role: object, cover: number, found: string[]}[]} de más a menos parecido; `cover` va de 0 a 100
 */
export function rankRoles(lines, roles, profileOf, dict, now = new Date()) {
  const cv = parseCv(lines, now);
  const ranked = [];
  for (const role of roles) {
    const keywords = matchKeywords(readOffer(profileOf(role), '', dict).keywords, cv).filter((k) => !k.neutral && k.type !== 'lang' && k.type !== 'edu');
    const total = keywords.reduce((sum, k) => sum + k.weight, 0);
    const hit = keywords.filter((k) => k.found);
    // Con una o dos cosas en la lista, acertar una no dice gran cosa: hacen falta al menos dos coincidencias.
    if (!total || hit.length < Math.min(2, keywords.length)) continue;
    ranked.push({ role, cover: Math.round((100 * hit.reduce((sum, k) => sum + k.weight, 0)) / total), found: hit.map((k) => k.label) });
  }
  return ranked.sort((a, b) => b.cover - a.cover || b.found.length - a.found.length || a.role.name.localeCompare(b.role.name, getLang()));
}
