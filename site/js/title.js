// Deduce el nombre del puesto a partir del texto de la oferta, para no pedírselo al usuario.

const GENERIC_RE = /^(acerca del empleo|sobre el empleo|about the job|about this job|descripci[oó]n|descripci[oó]n del (puesto|empleo)|descripci[oó]n de la oferta|oferta de empleo|job description|detalles del empleo|job details|informaci[oó]n de la oferta|empleo|oferta)$/i;

/**
 * @param {string} jdText texto de la oferta tal como se ha pegado
 * @returns {string} el título más probable, o '' si ninguna de las primeras líneas lo parece
 */
export function guessTitle(jdText) {
  const lines = String(jdText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 8);
  for (const raw of lines) {
    const line = raw.replace(/^[#*•·\-–—\s]+|[*:\s]+$/g, '');
    const words = line.split(/\s+/).length;
    if (!line || GENERIC_RE.test(line)) continue;
    if (words > 9 || line.length > 80) continue; // una frase, no un título
    if (/[.!?¿¡]/.test(line)) continue; // eslogan o frase comercial
    if (!/\p{L}{3,}/u.test(line)) continue;
    const letters = line.replace(/[^\p{L}]/gu, '');
    const shouting = letters.length > 4 && letters === letters.toUpperCase();
    return shouting ? line.charAt(0) + line.slice(1).toLowerCase() : line;
  }
  return '';
}
