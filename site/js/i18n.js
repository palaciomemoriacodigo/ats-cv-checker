// Idioma de la página: español (por defecto) o inglés.
//
// Los textos se escriben en el sitio donde se usan, con las dos versiones juntas:
//   L('Analizar CV', 'Check my CV')
// Así no hay claves que mantener ni textos que se queden sin traducir sin que se vea.
// Los módulos del motor (scoring, keywords…) también lo usan, de modo que un análisis
// sale en el idioma que esté elegido en ese momento.

let lang = 'es';

/** @returns {'es'|'en'} */
export const getLang = () => lang;

/** @param {string} value 'en' para inglés; cualquier otra cosa deja el español */
export function setLang(value) {
  lang = value === 'en' ? 'en' : 'es';
}

/** El texto en el idioma elegido. */
export const L = (es, en) => (lang === 'en' ? en : es);

/** Un número con decimales como se escribe en cada idioma: «7,3» o «7.3». */
export const decimal = (value) => String(value).replace('.', lang === 'en' ? '.' : ',');

/** «1 cosa» / «3 cosas» con el número delante. */
export const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Configuración regional para fechas y orden alfabético. */
export const locale = () => (lang === 'en' ? 'en-GB' : 'es-ES');
