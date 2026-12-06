// Puestos habituales y lo que suelen pedir sus ofertas, para preparar un CV «para un puesto en
// general» sin una oferta concreta delante. La lista es orientativa y está en data/roles.txt.

import { normalize, stem, isStop } from './textutils.js';
import { L } from './i18n.js';

/**
 * @param {string} text contenido de data/roles.txt
 * @returns {{name: string, sector: string, aliases: string[], must: string[], nice: string[]}[]}
 */
export function parseRoles(text) {
  const roles = [];
  let sector = '';
  const items = (value) => value.split(';').map((v) => v.trim()).filter(Boolean);
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const cut = line.indexOf(':');
    const key = line.slice(0, cut).trim();
    const value = line.slice(cut + 1).trim();
    if (key === 'sector') {
      sector = value;
    } else if (key === 'puesto') {
      const [name, others = ''] = value.split('=');
      roles.push({ name: name.trim(), sector, aliases: others.split('|').map((a) => a.trim()).filter(Boolean), must: [], nice: [] });
    } else if (key === 'pide' && roles.length) {
      roles[roles.length - 1].must = items(value);
    } else if (key === 'valora' && roles.length) {
      roles[roles.length - 1].nice = items(value);
    }
  }
  return roles;
}

// Lo que en un anuncio acompaña al nombre del puesto sin cambiar de qué puesto se trata.
const NOISE = /\b(h\s*\/\s*m(\s*\/\s*[dx])?|m\s*\/\s*h|f\s*\/\s*m|junior|senior|jr|sr|semi senior|en practicas|practicas|becario|becaria|trainee|oficial de (primera|segunda|tercera))\b/g;

/**
 * Las palabras con significado del nombre de un puesto, reducidas a su raíz: «Enfermera»,
 * «enfermero/a» y «Enfermeros» son el mismo puesto.
 */
export function roleWords(text) {
  const clean = normalize(text)
    .replace(/\(([^)]*)\)/g, ' $1 ')
    .replace(/([a-z])\s*\/\s*(a|o|as|os|ora|or|a\/o|o\/a)\b/g, '$1')
    .replace(/[-–](a|o)\b/g, '')
    .replace(NOISE, ' ')
    .replace(/[^a-z0-9+#.&/ ]/g, ' ');
  return clean.split(/\s+/).filter((word) => word && !isStop(word)).map((word) => stem(word));
}

const roleKey = (text) => roleWords(text).join(' ');
const namesOf = (role) => [role.name, ...role.aliases];

/**
 * Busca el puesto que corresponde a lo que ha escrito la persona. Primero el nombre exacto;
 * si no, el nombre más largo que esté contenido en lo escrito («responsable de marketing
 * digital en Valencia» contiene «marketing digital»).
 * @returns {object|null}
 */
export function findRole(roles, input) {
  const wanted = roleKey(input);
  if (!wanted) return null;
  let best = null;
  let bestLength = 0;
  for (const role of roles) {
    for (const name of namesOf(role)) {
      const candidate = roleKey(name);
      if (!candidate) continue;
      if (candidate === wanted) return role;
      if (candidate.length > bestLength && ` ${wanted} `.includes(` ${candidate} `)) {
        best = role;
        bestLength = candidate.length;
      }
    }
  }
  return best;
}

/**
 * Puestos parecidos a lo escrito, para proponerlos cuando no hay uno exacto: los que
 * comparten más palabras con significado, primero los que comparten la primera.
 * @returns {object[]}
 */
export function suggestRoles(roles, input, limit = 5) {
  const wanted = roleWords(input);
  if (!wanted.length) return [];
  // «Técnico», «responsable» o «auxiliar» no distinguen un puesto de otro.
  const weak = new Set(['tecnico', 'responsable', 'auxiliar', 'jefe', 'director', 'gestor', 'operario', 'especialista', 'ayudante', 'encargado', 'oficial', 'personal', 'agente', 'asesor', 'coordinador', 'empleado', 'supervisor', 'digital', 'general'].map((w) => stem(w)));
  const scored = [];
  for (const role of roles) {
    let top = 0;
    for (const name of namesOf(role)) {
      const words = roleWords(name);
      let score = 0;
      for (const word of words) {
        if (!wanted.includes(word)) continue;
        score += weak.has(word) ? 0.4 : 2;
      }
      // Una raíz escrita a medias también cuenta: «enferm» apunta a «enfermero».
      const partial = wanted[wanted.length - 1];
      if (!score && partial.length >= 4 && words.some((word) => !weak.has(word) && word.startsWith(partial))) score = 1.5;
      if (score >= 1.5) top = Math.max(top, score / Math.sqrt(words.length));
    }
    if (top) scored.push({ role, score: top });
  }
  return scored.sort((a, b) => b.score - a.score || a.role.name.localeCompare(b.role.name, 'es')).slice(0, limit).map((s) => s.role);
}

const byName = (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' });

/** Los puestos en orden alfabético, sin distinguir mayúsculas ni tildes. */
export function sortedRoles(roles) {
  return [...roles].sort((a, b) => byName(a.name, b.name));
}

/** Los puestos agrupados por sector, con los sectores y sus puestos en orden alfabético. */
export function rolesBySector(roles) {
  const groups = new Map();
  for (const role of sortedRoles(roles)) {
    if (!groups.has(role.sector)) groups.set(role.sector, []);
    groups.get(role.sector).push(role);
  }
  return [...groups].map(([sector, list]) => ({ sector, roles: list })).sort((a, b) => byName(a.sector, b.sector));
}

/** La lista del puesto con la forma de una oferta, que es lo que entiende el analizador. */
export function profileText(role) {
  const block = (heading, list) => (list.length ? `${heading}\n${list.map((item) => `- ${item}`).join('\n')}` : '');
  return [block(L('Requisitos', 'Requirements'), role.must), block(L('Se valorará', 'Nice to have'), role.nice)].filter(Boolean).join('\n\n');
}
