// Genera los prompts que el usuario puede copiar en su propia IA, a partir de lo detectado.

import { priority, needsContext } from './scoring.js';

const RULES = `Reglas que debes respetar:
- No inventes experiencia, cifras, títulos, fechas ni herramientas. Si te falta un dato, pregúntamelo.
- Antes de reescribir nada, hazme las preguntas que necesites y espera mis respuestas.
- Escribe en el mismo idioma que la oferta.
- No repitas una misma palabra clave más de dos o tres veces: debe aparecer de forma natural dentro de una frase.
- Mantén un formato que un ATS pueda leer: una sola columna, sin tablas, sin iconos ni imágenes, y con encabezados estándar (Perfil profesional, Experiencia profesional, Formación, Habilidades, Idiomas).`;

function contextBlock({ title, jdText, cvText }) {
  const jd = jdText ? jdText.trim() : '[Pega aquí el texto completo de la oferta]';
  const cv = cvText ? cvText.trim() : '[Pega aquí el texto completo de tu CV]';
  return `PUESTO: ${title || '[Título del puesto]'}

OFERTA:
"""
${jd}
"""

MI CV ACTUAL:
"""
${cv}
"""`;
}

const list = (items) => items.map((i) => `- ${i}`).join('\n');

/**
 * @param {object} report informe de analyze()
 * @param {string[]} ignored ids de palabras clave que el usuario ha descartado
 * @param {{title: string, jdText?: string, cvText?: string}} ctx textos a incluir (opcionales)
 * @returns {{prompts: {id: string, title: string, why: string, text: string}[], manual: {title: string, detail: string}[]}}
 */
export function buildPrompts(report, ignored, ctx) {
  const skip = new Set(ignored);
  const active = report.match.keywords.filter((k) => !skip.has(k.id));
  const byWeight = (a, b) => b.weight - a.weight;
  const missing = active.filter((k) => !k.found).sort(byWeight);
  const missingTop = missing.slice(0, 15);
  const listOnly = active
    .filter((k) => k.found && !k.inContext && needsContext(k))
    .sort(byWeight)
    .slice(0, 10);
  const ex = report.qual.examples || {};
  const qualStatus = Object.fromEntries(report.qual.checks.map((c) => [c.id, c.status]));
  const block = contextBlock(ctx);
  const prompts = [];

  const describe = (k) => `${k.label}${k.mode === 'must' ? ' (requisito)' : k.mode === 'nice' ? ' (valorable)' : ''}`;

  // 1. Revisión completa
  const findings = [];
  if (missingTop.length) findings.push(`Palabras clave de la oferta que no aparecen en mi CV:\n${list(missingTop.map(describe))}`);
  if (listOnly.length) findings.push(`Habilidades que solo menciono en una lista, sin explicar dónde las usé:\n${list(listOnly.map((k) => k.label))}`);
  if (qualStatus.numbers && qualStatus.numbers !== 'ok') findings.push('Mis frases de experiencia tienen pocas cifras o resultados medibles.');
  if (qualStatus.verbs && qualStatus.verbs !== 'ok') findings.push('Muchas frases no empiezan por un verbo de acción (uso fórmulas como «Responsable de»).');
  if (qualStatus.bullets && qualStatus.bullets !== 'ok') findings.push('Algunas frases son demasiado largas.');
  if (ex.cliches && ex.cliches.length) findings.push(`Uso adjetivos genéricos: ${ex.cliches.join(', ')}.`);
  if (report.match.title !== null && report.match.title < 1 && ctx.title) findings.push(`El título del puesto («${ctx.title}») no aparece tal cual en mi CV.`);

  prompts.push({
    id: 'full',
    title: 'Revisión completa del CV para esta oferta',
    why: 'Un único prompt con todo lo detectado. Empieza por aquí si quieres hacerlo de una vez.',
    text: `Actúa como un especialista en selección que conoce bien cómo funcionan los ATS. Quiero adaptar mi CV a una oferta concreta.

Un analizador ha detectado lo siguiente:
${findings.length ? findings.map((f, i) => `${i + 1}. ${f}`).join('\n\n') : 'No ha detectado problemas importantes; busca solo mejoras de redacción.'}

Trabaja en este orden:
1. Para cada palabra clave que falta, pregúntame si tengo experiencia real con ella y en qué puesto. No la añadas si te digo que no.
2. Pídeme las cifras que necesites para convertir mis tareas en logros medibles.
3. Con mis respuestas, reescribe el CV completo en texto plano.
4. Al final, enumera qué palabras clave has incorporado y cuáles has dejado fuera por no tener yo esa experiencia.

${RULES}

${block}`,
  });

  // 2. Palabras clave que faltan
  if (missingTop.length) {
    prompts.push({
      id: 'missing',
      title: `Incorporar las ${missingTop.length} palabras clave que faltan`,
      why: 'Es lo que más sube el encaje con la oferta, que pesa la mitad de la nota.',
      text: `Estas palabras clave aparecen en la oferta pero no en mi CV, ordenadas por importancia:
${list(missingTop.map((k) => `${describe(k)} — prioridad ${priority(k)}`))}

Recórrelas una a una y pregúntame: «¿Has trabajado con X? ¿En qué puesto y para qué?».
Con lo que te responda:
- Si tengo esa experiencia, propón la frase exacta de mi CV donde encaja y reescríbela incluyendo el término tal como lo escribe la oferta.
- Si la conozco con otro nombre, usa el nombre de la oferta.
- Si no la tengo, no la incluyas y dímelo.

${RULES}

${block}`,
    });
  }

  // 3. Habilidades sin contexto
  if (listOnly.length) {
    prompts.push({
      id: 'context',
      title: 'Dar contexto a habilidades que solo están en una lista',
      why: 'Una habilidad dentro de un logro pesa más que la misma palabra suelta en una lista.',
      text: `En mi CV estas habilidades solo aparecen dentro de una lista, sin que se vea dónde las apliqué:
${list(listOnly.map((k) => k.label))}

Para cada una, pregúntame en qué puesto la usé y qué conseguí con ella. Después reescribe una viñeta de ese puesto para que la habilidad aparezca dentro de un logro concreto. Mantén también la lista de habilidades.

${RULES}

${block}`,
    });
  }

  // 4. Logros medibles
  if (qualStatus.numbers && qualStatus.numbers !== 'ok') {
    const samples = (ex.noNumbers || []).length ? `\nAlgunas frases de mi CV sin ningún dato:\n${list(ex.noNumbers)}\n` : '';
    prompts.push({
      id: 'numbers',
      title: 'Convertir tareas en logros con cifras',
      why: 'Los reclutadores y los sistemas de ranking valoran resultados, no listas de funciones.',
      text: `Mis frases de experiencia describen tareas pero casi no incluyen resultados medibles.
${samples}
Para cada frase de mi experiencia que no tenga cifras, hazme una o dos preguntas para obtener un dato: volumen, porcentaje de mejora, tiempo ahorrado, dinero, tamaño del equipo o frecuencia.
Después reescribe cada frase con esta estructura: verbo de acción + qué hice + resultado medible. Máximo dos líneas por viñeta.
Si no tengo una cifra exacta, propón una formulación honesta con una estimación que yo pueda confirmar.

${RULES}

${block}`,
    });
  }

  // 5. Verbos de acción / frases largas
  const styleIssue = (qualStatus.verbs && qualStatus.verbs !== 'ok') || (qualStatus.bullets && qualStatus.bullets !== 'ok') || (ex.cliches || []).length;
  if (styleIssue) {
    const samples = [...(ex.weakStart || []), ...(ex.long || [])].slice(0, 6);
    prompts.push({
      id: 'style',
      title: 'Mejorar la redacción de las viñetas',
      why: 'Frases cortas que empiezan por la acción se leen mejor, también por una máquina.',
      text: `Revisa la redacción de mi experiencia profesional sin cambiar los hechos:
- Empieza cada viñeta por un verbo de acción en pasado («Desarrollé», «Reduje», «Coordiné»). Elimina arranques como «Responsable de» o «Encargado de».
- Divide las frases de más de dos líneas.
${(ex.cliches || []).length ? `- Sustituye estos adjetivos genéricos por un hecho que los demuestre, o elimínalos: ${ex.cliches.join(', ')}.\n` : ''}${samples.length ? `\nFrases a revisar primero:\n${list(samples)}\n` : ''}
Devuélveme cada frase original junto a tu propuesta para que pueda compararlas.

${RULES}

${block}`,
    });
  }

  // 6. Perfil profesional
  if (ctx.title && (report.match.title === null || report.match.title < 1)) {
    prompts.push({
      id: 'summary',
      title: 'Escribir un perfil profesional orientado al puesto',
      why: 'El título del puesto no aparece en tu CV y es uno de los términos por los que más se filtra.',
      text: `Escribe un perfil profesional de 3 o 4 líneas para encabezar mi CV, orientado al puesto «${ctx.title}».
- Si mi experiencia lo justifica, incluye el título del puesto tal como aparece en la oferta. Si no, usa el título real más cercano que yo haya tenido y pregúntame antes.
- Menciona mis años de experiencia, mis dos o tres puntos fuertes más relevantes para esta oferta y un logro concreto.
- Nada de adjetivos genéricos.
Dame tres versiones para elegir.

${RULES}

${block}`,
    });
  }

  const manual = report.leg.checks.filter((c) => c.status !== 'ok').map((c) => ({ title: c.title, detail: c.detail }));
  return { prompts, manual };
}
