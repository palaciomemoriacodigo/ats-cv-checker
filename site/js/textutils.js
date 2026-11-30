// Utilidades de texto compartidas por todo el motor (sin dependencias del navegador).

/** Quita tildes y diacríticos conservando mayúsculas/minúsculas. */
export function stripAccents(str) {
  return str.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Forma canónica para comparar: minúsculas, sin tildes, guiones como espacio. */
export function normalize(str) {
  return stripAccents(str)
    .toLowerCase()
    .replace(/[‐-―_-]+/g, ' ')
    .replace(/[ \t ]+/g, ' ')
    .trim();
}

/** Palabras de un texto ya normalizado. Conserva + y # para "c++" o "c#". */
export function tokenize(normalized) {
  return normalized.match(/[a-z0-9]+[+#]*/g) || [];
}

export function wordCount(text) {
  return (text.match(/[\p{L}\p{N}]+/gu) || []).length;
}

const ES = `a al algo algun alguna algunas alguno algunos ante antes asi aun aunque bajo bien cada casi como con contra cual cuales
cuando de del desde donde dos durante e el ella ellas ello ellos en entre era eran eres es esa esas ese eso esos esta estaba estado
estan estar estas este esto estos fue fueron ha habia han hasta hay la las le les lo los mas me mi mis mucho muy nada ni no nos
nosotros nuestra nuestras nuestro nuestros o os otra otras otro otros para pero poco por porque que quien quienes se sea sean segun
ser si sido sin sobre solo son su sus tal tambien tanto te tendra tener tiene tienen toda todas todo todos tu tus un una unas uno unos
usted ustedes y ya yo etc mediante asi tras hacia sera seran puede pueden debe deben asi mismo misma nuestros`;

const EN = `a about above after again all also am an and any are as at be because been before being below between both but by can
could did do does doing down during each either few for from further had has have having he her here hers him his how i if in into
is it its itself just may me might more most must my no nor not of off on once only or other our ours out over own per same she
should so some such than that the their them then there these they this those through to too under until up us very was we were
what when where which while who whom why will with within without would you your yours etc via across among ll re ve`;

export const STOP_ES = new Set(ES.split(/\s+/));
export const STOP_EN = new Set(EN.split(/\s+/));

export function isStop(word) {
  return STOP_ES.has(word) || STOP_EN.has(word);
}

/**
 * Raíz aproximada de una palabra normalizada, válida para español e inglés.
 * Solo sirve para comparar singular/plural y género; no es un lematizador.
 */
export function stem(word) {
  if (word.length <= 3 || /\d/.test(word)) return word;
  let w = word.replace(/ciones$/, 'cion');
  if (w.length > 4) w = w.replace(/s$/, '');
  if (w.length > 4) w = w.replace(/[aeo]$/, '');
  return w;
}

/** Idioma dominante de un texto: 'es', 'en' o null si no hay señal suficiente. */
export function detectLang(text) {
  const words = tokenize(normalize(text));
  let es = 0;
  let en = 0;
  for (const w of words) {
    const inEs = STOP_ES.has(w);
    const inEn = STOP_EN.has(w);
    if (inEs && !inEn) es++;
    else if (inEn && !inEs) en++;
  }
  if (es + en < 8) return null;
  return es >= en ? 'es' : 'en';
}

export function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function clamp(x, min, max) {
  return Math.min(max, Math.max(min, x));
}
