// Comparación entre dos versiones del CV analizadas contra la misma oferta.

import { computeScores } from './scoring.js';

function okMap(report) {
  const map = new Map();
  for (const c of [...report.leg.checks, ...report.qual.checks]) map.set(c.id, c);
  return map;
}

/**
 * @returns {{delta: object, verdict: 'better'|'worse'|'same', gained: string[], lost: string[],
 *            fixed: object[], broken: object[], sameEngine: boolean}}
 */
export function compareReports(prev, curr, ignored = []) {
  const a = computeScores(prev, ignored);
  const b = computeScores(curr, ignored);
  const delta = { total: b.total - a.total, leg: b.leg - a.leg, match: b.match - a.match, qual: b.qual - a.qual };

  const skip = new Set(ignored);
  const prevFound = new Map(prev.match.keywords.map((k) => [k.id, k.found]));
  const gained = [];
  const lost = [];
  for (const k of curr.match.keywords) {
    if (skip.has(k.id) || k.neutral || !prevFound.has(k.id)) continue;
    if (k.found && !prevFound.get(k.id)) gained.push(k.label);
    if (!k.found && prevFound.get(k.id)) lost.push(k.label);
  }

  const before = okMap(prev);
  const fixed = [];
  const broken = [];
  for (const [id, now] of okMap(curr)) {
    const was = before.get(id);
    if (!was) continue;
    if (was.status !== 'ok' && now.status === 'ok') fixed.push({ id, title: now.title });
    if (was.status === 'ok' && now.status !== 'ok') broken.push({ id, title: now.title, detail: now.detail });
  }

  const verdict = delta.total >= 2 ? 'better' : delta.total <= -2 ? 'worse' : 'same';
  return { delta, verdict, gained, lost, fixed, broken, sameEngine: prev.engine === curr.engine };
}
