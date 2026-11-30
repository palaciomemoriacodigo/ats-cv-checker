// Diccionario de habilidades: un archivo de texto por sector en data/skills/.
//
// Cada línea es una habilidad:
//   tipo: Nombre = sinónimo, sinónimo | + Relacionada, Relacionada | cs Sigla | noself
//
//   tipo      tool (herramienta), hard (conocimiento), cert (carné o certificación),
//             lang (idioma), edu (titulación) o soft (competencia personal).
//   =         sinónimos y traducciones: cuentan como la misma habilidad.
//   +         habilidades relacionadas pero distintas: cada una es una entrada propia del mismo tipo.
//   cs        formas que solo valen con esas mayúsculas exactas («R», «Go», «ESO»).
//   noself    el nombre no se busca tal cual, solo sus sinónimos (para nombres demasiado genéricos).
//
// Las líneas vacías y las que empiezan por # se ignoran.

export const SKILL_FILES = [
  'informatica', 'datos', 'marketing-ventas', 'finanzas-legal', 'rrhh-administracion', 'logistica-industria',
  'ciencia-salud', 'comercio-hosteleria-servicios', 'educacion-social', 'diseno-contenido', 'transversal',
];

const TYPES = new Set(['tool', 'hard', 'cert', 'lang', 'edu', 'soft']);
const items = (text) => text.split(',').map((s) => s.trim()).filter(Boolean);

/**
 * Convierte el texto de un archivo de habilidades en entradas para compileDict.
 * @param {string} text contenido del archivo
 * @param {string} [source] nombre del archivo, para los mensajes de error
 */
export function parseSkills(text, source = '') {
  const entries = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const where = `${source}:${i + 1}`;
    const [head, ...parts] = line.split('|').map((s) => s.trim());
    const m = head.match(/^([a-z]+):\s*([^=]+?)\s*(?:=\s*(.+))?$/);
    if (!m || !TYPES.has(m[1])) throw new Error(`Línea no válida en ${where}: ${line}`);
    const entry = { n: m[2], t: m[1], a: m[3] ? items(m[3]) : [] };
    for (const part of parts) {
      if (part.startsWith('+')) entry.rel = items(part.slice(1));
      else if (part.startsWith('cs ')) entry.cs = items(part.slice(3));
      else if (part === 'noself') entry.noSelf = true;
      else throw new Error(`Parte no reconocida en ${where}: ${part}`);
    }
    entries.push(entry);
  });
  return entries;
}
