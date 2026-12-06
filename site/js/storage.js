// Historial de ofertas y versiones. Se guarda solo en el navegador (localStorage).
// No se guarda el texto del CV: solo el resultado del análisis.

import { L } from './i18n.js';

const KEY = 'atscv.v1';

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function emptyState() {
  return { offers: [] };
}

function isValid(state) {
  return (
    state &&
    Array.isArray(state.offers) &&
    state.offers.every(
      (o) =>
        o && typeof o.id === 'string' && typeof o.title === 'string' && typeof o.jdText === 'string' &&
        Array.isArray(o.versions) && Array.isArray(o.ignored) &&
        o.versions.every((v) => v && typeof v.id === 'string' && v.leg && v.qual && v.match && Array.isArray(v.match.keywords))
    )
  );
}

export function loadState(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage.getItem(KEY));
    return isValid(parsed) ? parsed : emptyState();
  } catch {
    return emptyState();
  }
}

/** @returns {boolean} false si el navegador no permite guardar (modo privado, almacenamiento lleno…) */
export function saveState(state, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/**
 * Trae a un análisis nuevo lo que la persona ya respondió en otros sobre las mismas cosas
 * («lo tengo», «algo», «no lo tengo») y dónde las usó, para no preguntárselo otra vez.
 * Los idiomas y los años de experiencia no se recuerdan: dependen del nivel que pida cada oferta.
 * @param {string[]} ids palabras clave que este análisis echa en falta en el CV
 * @returns {string[]} ids cuya respuesta se ha recordado
 */
export function recallAnswers(state, offer, ids) {
  const recalled = [];
  // Las ofertas van de la más reciente a la más antigua: manda la última respuesta.
  const others = state.offers.filter((o) => o !== offer && !o.example && o.answers);
  for (const id of ids) {
    if (/^(lang|exp):/.test(id) || (offer.answers && offer.answers[id])) continue;
    const source = others.find((o) => o.answers[id]);
    if (!source) continue;
    offer.answers[id] = source.answers[id];
    if (source.details && source.details[id] && source.answers[id] !== 'no') offer.details[id] = source.details[id];
    recalled.push(id);
  }
  if (recalled.length) offer.recalled = recalled;
  return recalled;
}

export function findOffer(state, title, jdText) {
  return state.offers.find((o) => !o.example && o.title.trim() === title.trim() && o.jdText.trim() === jdText.trim()) || null;
}

export function createOffer(state, { title, jdText, generic = false }) {
  // `answers` guarda lo que el usuario dice tener de cada cosa que la oferta pide y su CV no menciona;
  // `details`, dónde o para qué lo ha usado, con sus palabras.
  const offer = { id: newId(), title: title.trim(), jdText, createdAt: new Date().toISOString(), ignored: [], answers: {}, details: {}, versions: [] };
  // Un «puesto en general» no tiene oferta: `jdText` es la lista de lo que suele pedirse.
  if (generic) offer.generic = true;
  state.offers.unshift(offer);
  return offer;
}

/** Guarda el informe como nueva versión, sin las frases literales del CV. */
export function addVersion(offer, report) {
  const stored = {
    ...report,
    id: newId(),
    qual: { ...report.qual, examples: { cliches: (report.qual.examples && report.qual.examples.cliches) || [] } },
  };
  offer.versions.push(stored);
  return stored;
}

export function removeVersion(offer, versionId) {
  offer.versions = offer.versions.filter((v) => v.id !== versionId);
}

export function removeOffer(state, offerId) {
  state.offers = state.offers.filter((o) => o.id !== offerId);
}

/** En qué punto está una candidatura. La primera es la de partida y no se guarda. */
export const STATUSES = [['', 'Sin enviar', 'Not sent'], ['sent', 'Enviada', 'Applied'], ['interview', 'En entrevistas', 'Interviewing'], ['offer', 'Me han hecho una oferta', 'Got an offer'], ['closed', 'Descartada', 'Closed']];

/** Apunta el estado de la candidatura. Un valor desconocido la deja «sin enviar». */
export function setStatus(offer, status) {
  if (status && STATUSES.some(([id]) => id === status)) offer.status = status;
  else delete offer.status;
}

export function exportState(state) {
  return JSON.stringify({ app: 'ats-cv-checker', exportedAt: new Date().toISOString(), ...state }, null, 2);
}

/**
 * Añade al estado las ofertas de una copia exportada. Las que ya existen se
 * sustituyen por la copia.
 * @returns {number} ofertas importadas
 */
export function importState(state, json) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error(L('El archivo no es una copia válida.', 'The file is not a valid backup.'));
  }
  const incoming = { offers: data && data.offers };
  if (!isValid(incoming)) throw new Error(L('El archivo no es una copia válida de este historial.', 'The file is not a valid backup of this history.'));
  const ids = new Set(incoming.offers.map((o) => o.id));
  state.offers = [...incoming.offers, ...state.offers.filter((o) => !ids.has(o.id))];
  return incoming.offers.length;
}
