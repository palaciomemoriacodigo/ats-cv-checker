// Puestos habituales y lo que suelen pedir sus ofertas, para preparar un CV «para un puesto en
// general» sin una oferta concreta delante. La lista es orientativa y está en data/roles.txt.

import { normalize } from './textutils.js';

/**
 * @param {string} text contenido de data/roles.txt
 * @returns {{name: string, aliases: string[], must: string[], nice: string[]}[]}
 */
export function parseRoles(text) {
  const roles = [];
  const items = (value) => value.split(';').map((v) => v.trim()).filter(Boolean);
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const cut = line.indexOf(':');
    const key = line.slice(0, cut).trim();
    const value = line.slice(cut + 1).trim();
    if (key === 'puesto') {
      const [name, others = ''] = value.split('=');
      roles.push({ name: name.trim(), aliases: others.split('|').map((a) => a.trim()).filter(Boolean), must: [], nice: [] });
    } else if (key === 'pide' && roles.length) {
      roles[roles.length - 1].must = items(value);
    } else if (key === 'valora' && roles.length) {
      roles[roles.length - 1].nice = items(value);
    }
  }
  return roles;
}

const key = (text) => normalize(text).replace(/[^a-z0-9+#.&/ ]/g, ' ').replace(/\s+/g, ' ').trim();
/** Sin la marca de género ni el nivel: «Analista de datos junior (h/m)» es «analista de datos». */
const core = (text) => key(text).replace(/\((h\s*\/?\s*m|m\s*\/?\s*h|f\s*\/?\s*m)[^)]*\)|\b(h\/m|m\/h|a\/o|o\/a)\b/g, ' ').replace(/\b(junior|senior|jr|sr|semi senior|en practicas|practicas|becario|becaria)\b/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Busca el puesto que mejor corresponde a lo que ha escrito la persona.
 * Primero el nombre exacto, luego el nombre más largo que esté contenido en lo escrito.
 * @returns {object|null}
 */
export function findRole(roles, input) {
  const wanted = core(input);
  if (wanted.length < 2) return null;
  let best = null;
  let bestLength = 0;
  for (const role of roles) {
    for (const name of [role.name, ...role.aliases]) {
      const candidate = core(name);
      if (candidate === wanted) return role;
      // «responsable de marketing digital en Valencia» contiene «marketing digital».
      const inside = candidate.length >= 3 && new RegExp(`(^| )${candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`).test(wanted);
      if (inside && candidate.length > bestLength) {
        best = role;
        bestLength = candidate.length;
      }
    }
  }
  return best;
}

/** La lista del puesto con la forma de una oferta, que es lo que entiende el analizador. */
export function profileText(role) {
  const block = (heading, list) => (list.length ? `${heading}\n${list.map((item) => `- ${item}`).join('\n')}` : '');
  return [block('Requisitos', role.must), block('Se valorará', role.nice)].filter(Boolean).join('\n\n');
}
