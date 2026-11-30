// Genera los prompts que el usuario puede copiar en su propia IA, a partir de lo detectado.

import { needsContext, honestPlan } from './scoring.js';
import { CV_START, CV_END } from './aitext.js';

const ROLE = 'Eres un consultor de selección con experiencia en procesos que filtran candidaturas con ATS (sistemas de seguimiento de candidatos). Vas a ayudarme a adaptar mi CV a una oferta concreta sin faltar a la verdad.';

const RULES = `## Reglas
- No inventes experiencia, cifras, títulos, fechas, niveles de idioma ni herramientas. Si te falta un dato, pregúntamelo. Si dudas de si algo es cierto, no lo pongas.
- Un CV con algo falso me perjudica: me lo pueden preguntar en la entrevista. Prefiero un CV que encaje menos y sea verdad.
- Usa los términos tal como los escribe la oferta cuando describan algo que de verdad he hecho.
- Cada palabra clave debe aparecer dentro de una frase que explique dónde la apliqué, no solo en una lista, y no más de dos o tres veces en todo el CV.
- Formato legible por un ATS: una sola columna, sin tablas, sin iconos ni imágenes, con encabezados estándar (Perfil profesional, Experiencia profesional, Formación, Habilidades, Idiomas) y fechas con el mismo formato en todo el documento.
- Escribe en el idioma de la oferta.`;

function dataBlock({ title, jdText, cvText }) {
  const jd = jdText ? jdText.trim() : '[Pega aquí el texto completo de la oferta]';
  const cv = cvText ? cvText.trim() : '[Pega aquí el texto completo de tu CV]';
  return `## Puesto
${title || '[Título del puesto]'}

## Oferta
"""
${jd}
"""

## Mi CV actual
"""
${cv}
"""`;
}

const list = (items) => items.map((i) => `- ${i}`).join('\n');
const tag = (k) => `${k.label}${k.mode === 'must' ? ' (requisito)' : k.mode === 'nice' ? ' (valorable)' : ''}`;

/** Lo que hay que contarle a la IA: qué se tiene, qué se tiene a medias, qué no y qué está sin confirmar. */
function diagnose(report, ignored, answers) {
  const skip = new Set(ignored);
  const active = report.match.keywords.filter((k) => !skip.has(k.id) && !k.neutral);
  const activeIds = new Set(active.map((k) => k.id));
  const plan = honestPlan(report, ignored, answers);
  return {
    have: plan.have.slice(0, 15),
    partial: plan.partial.slice(0, 15),
    lack: plan.lack,
    pending: plan.pending.slice(0, 15),
    unread: (report.match.requirements || []).filter((r) => !r.kw.some((id) => activeIds.has(id))).map((r) => r.text).slice(0, 8),
    listOnly: active.filter((k) => k.found && !k.inContext && needsContext(k)).sort((a, b) => b.weight - a.weight).slice(0, 10),
  };
}

/** Cómo decirle a la IA un requisito que es un hecho (idioma, años, titulación). */
function factLine(k) {
  if (k.type === 'lang') return `${k.label}: mi CV indica un nivel inferior o no menciona el idioma`;
  if (k.type === 'exp') return `${k.label}: las fechas de mi CV suman menos tiempo`;
  if (k.type === 'edu') return `${k.label}: mi CV no indica una titulación de ese nivel`;
  return tag(k);
}

/**
 * @param {object} report informe de analyze()
 * @param {string[]} ignored ids de palabras clave que el usuario ha descartado
 * @param {{title: string, jdText?: string, cvText?: string, answers?: object}} ctx textos a incluir (opcionales)
 *   y lo que el usuario ha declarado tener de cada cosa que falta ('yes', 'some' o 'no' por id)
 * @returns {{prompts: {id: string, title: string, why: string, text: string}[], manual: {title: string, detail: string}[]}}
 */
export function buildPrompts(report, ignored, ctx) {
  const { have, partial, lack, pending, unread, listOnly } = diagnose(report, ignored, ctx.answers || {});
  const ex = report.qual.examples || {};
  const status = Object.fromEntries(report.qual.checks.map((c) => [c.id, c.status]));
  const data = dataBlock(ctx);
  const prompts = [];
  const titleMissing = ctx.title && report.match.title !== null && report.match.title < 1;

  // Lo que la oferta pide y mi CV no dice, repartido según lo que tengo de verdad.
  const truth = [];
  if (have.length) truth.push(`La oferta lo pide, LO TENGO y mi CV no lo dice. Pregúntame dónde lo he usado y redáctalo:\n${list(have.map(factLine))}`);
  if (partial.length) truth.push(`La oferta lo pide y solo lo tengo A NIVEL BÁSICO o por formación. Inclúyelo con ese nivel, en Habilidades o Formación, nunca como experiencia profesional:\n${list(partial.map(tag))}`);
  if (lack.length) truth.push(`La oferta lo pide y NO LO TENGO. No lo incluyas en ningún caso, ni con otras palabras:\n${list(lack.map(factLine))}`);
  if (pending.length) truth.push(`La oferta lo pide, mi CV no lo dice y aún no te he confirmado si lo tengo. Pregúntamelo antes de tocarlo y no lo añadas si te digo que no:\n${list(pending.map(factLine))}`);

  // 1. Revisión completa
  const findings = [...truth];
  if (unread.length) findings.push(`Requisitos que el analizador no ha sabido evaluar. Compáralos tú con mi CV:\n${list(unread)}`);
  if (listOnly.length) findings.push(`Habilidades que solo menciono en una lista, sin explicar dónde las usé:\n${list(listOnly.map((k) => k.label))}`);
  const writing = [];
  if (status.numbers && status.numbers !== 'ok') writing.push('casi ninguna frase de experiencia incluye una cifra o un resultado');
  if (status.verbs && status.verbs !== 'ok') writing.push('muchas frases no empiezan por un verbo de acción');
  if (status.bullets && status.bullets !== 'ok') writing.push('hay frases demasiado largas');
  if ((ex.cliches || []).length) writing.push(`uso adjetivos genéricos (${ex.cliches.join(', ')})`);
  if (writing.length) findings.push(`Redacción: ${writing.join('; ')}.`);
  if (titleMissing) findings.push(`El título del puesto («${ctx.title}») no aparece tal cual en mi CV.`);

  prompts.push({
    id: 'full',
    title: 'Adaptar el CV completo a esta oferta',
    why: 'Un único prompt con todo el diagnóstico. Empieza por aquí.',
    text: `${ROLE}

Tu trabajo principal es destacar y ordenar lo que ya tengo y es relevante para esta oferta, no añadir cosas nuevas.

## Diagnóstico previo
Un analizador automático ha comparado mi CV con la oferta. Tómalo como punto de partida y corrígelo si ves que se equivoca.

${findings.length ? findings.join('\n\n') : 'No ha detectado carencias importantes; busca solo mejoras de redacción.'}

## Cómo quiero que trabajes
1. Hazme primero, en un solo mensaje, las preguntas imprescindibles (ocho como máximo): dónde he usado lo que te digo que tengo${pending.length ? ', si tengo de verdad lo que está sin confirmar' : ''}, y los datos que necesites para convertir mis tareas en dos o tres logros medibles por puesto.
2. Espera mis respuestas. No reescribas nada antes.
3. Con lo que te responda, reescribe el CV completo en texto plano: pon primero y con más detalle lo que más pesa en esta oferta, y resume o quita lo que no aporta. Escríbelo entre una línea que diga exactamente «${CV_START}» y otra que diga «${CV_END}», sin comentarios tuyos dentro.
4. Después de esas marcas, entrega también: una tabla «requisito de la oferta → frase del CV que lo cubre», la lista de todo lo que has añadido que no estaba en mi CV original, y los requisitos que sigo sin cumplir con una sugerencia honesta de cómo abordarlos en la carta o en la entrevista.

${RULES}

${data}`,
  });

  // 2. Lo que tengo y mi CV no dice
  const mine = [...have, ...partial, ...pending];
  if (mine.length) {
    prompts.push({
      id: 'missing',
      title: have.length + partial.length && !pending.length ? `Reflejar las ${mine.length} cosas que tengo y mi CV no dice` : `Repasar las ${mine.length} cosas que la oferta pide y mi CV no dice`,
      why: 'Es lo que más sube el encaje con la oferta, siempre que sea verdad.',
      text: `${ROLE}

${truth.join('\n\n')}

## Cómo quiero que trabajes
1. Pregúntame, en un solo mensaje, por cada cosa que digo tener${pending.length ? ' o que está sin confirmar' : ''}: en qué puesto la usé y para qué.
2. Con mis respuestas, dame la frase exacta de mi CV que cambiarías y tu propuesta, usando el término de la oferta.
3. Lo que solo tengo a nivel básico o por formación, dilo así en la frase («conocimientos básicos de…», «formación en…»).
4. Lo que no tengo, no lo incluyas. Dime cuánto pesa en esta oferta y si hay algo que sí tengo y que lo compense.

${RULES}

${data}`,
    });
  }

  // 3. Habilidades sin contexto
  if (listOnly.length) {
    prompts.push({
      id: 'context',
      title: 'Dar contexto a habilidades que solo están en una lista',
      why: 'Una habilidad dentro de un logro pesa más que la misma palabra suelta en una lista.',
      text: `${ROLE}

En mi CV estas habilidades solo aparecen dentro de una lista, sin que se vea dónde las apliqué:
${list(listOnly.map((k) => k.label))}

Pregúntame, en un solo mensaje, en qué puesto usé cada una y qué conseguí con ella. Después reescribe una viñeta de ese puesto para que la habilidad aparezca dentro de un logro concreto. Mantén también la lista de habilidades.

${RULES}

${data}`,
    });
  }

  // 4. Logros medibles
  if (status.numbers && status.numbers !== 'ok') {
    const samples = (ex.noNumbers || []).length ? `\nAlgunas frases de mi CV sin ningún dato:\n${list(ex.noNumbers)}\n` : '';
    prompts.push({
      id: 'numbers',
      title: 'Convertir tareas en logros con cifras',
      why: 'Los reclutadores y los sistemas de ranking valoran resultados, no listas de funciones.',
      text: `${ROLE}

Mis frases de experiencia describen tareas pero casi no incluyen resultados medibles.
${samples}
## Cómo quiero que trabajes
1. Recorre mi experiencia puesto por puesto y pregúntame, en un solo mensaje, los datos que necesites: volumen, frecuencia, tiempo ahorrado, porcentaje de mejora, dinero, número de usuarios o tamaño del equipo.
2. Con mis respuestas, reescribe cada viñeta así: verbo de acción + qué hice + con qué herramienta + resultado medible. Dos líneas como máximo.
3. Si no tengo una cifra exacta, propón una estimación prudente y márcala para que yo la confirme.
4. Deja entre tres y cinco viñetas por puesto, con las más relevantes para esta oferta primero.

${RULES}

${data}`,
    });
  }

  // 5. Redacción
  const styleIssue = (status.verbs && status.verbs !== 'ok') || (status.bullets && status.bullets !== 'ok') || (ex.cliches || []).length;
  if (styleIssue) {
    const samples = [...(ex.weakStart || []), ...(ex.long || [])].slice(0, 6);
    prompts.push({
      id: 'style',
      title: 'Mejorar la redacción de las viñetas',
      why: 'Frases cortas que empiezan por la acción se leen mejor, también por una máquina.',
      text: `${ROLE}

Revisa la redacción de mi experiencia profesional sin cambiar los hechos:
- Empieza cada viñeta por un verbo de acción en pasado («Desarrollé», «Reduje», «Coordiné»). Elimina arranques como «Responsable de» o «Encargado de».
- Divide las frases de más de dos líneas.
${(ex.cliches || []).length ? `- Sustituye estos adjetivos genéricos por un hecho que los demuestre, o elimínalos: ${ex.cliches.join(', ')}.\n` : ''}${samples.length ? `\nFrases a revisar primero:\n${list(samples)}\n` : ''}
Devuélveme cada frase original junto a tu propuesta para que pueda compararlas.

${RULES}

${data}`,
    });
  }

  // 6. Perfil profesional
  if (ctx.title && (report.match.title === null || report.match.title < 1)) {
    prompts.push({
      id: 'summary',
      title: 'Escribir un perfil profesional orientado al puesto',
      why: 'El título del puesto no aparece en tu CV y es uno de los términos por los que más se filtra.',
      text: `${ROLE}

Escribe un perfil profesional de tres o cuatro líneas para encabezar mi CV, orientado al puesto «${ctx.title}».
- Si mi experiencia lo justifica, incluye el título del puesto tal como aparece en la oferta. Si no, usa el título real más cercano que yo haya tenido y pregúntame antes.
- Menciona mis años de experiencia, mis dos o tres puntos fuertes más relevantes para esta oferta y un logro concreto.
- Nada de adjetivos genéricos.
Dame tres versiones para elegir.

${RULES}

${data}`,
    });
  }

  // 7 y 8. Lo que viene después del CV: carta y entrevista.
  const skip = new Set(ignored);
  const covered = report.match.keywords.filter((k) => !skip.has(k.id) && !k.neutral && k.found).sort((a, b) => b.weight - a.weight).slice(0, 8).map((k) => k.label);
  const gaps = [...lack, ...pending].slice(0, 10).map(factLine);
  const extra = [...have, ...partial].slice(0, 8).map(factLine);
  const picture = `${covered.length ? `Lo que un analizador ve que sí cumplo:\n${list(covered)}` : 'Un analizador no ha encontrado requisitos de la oferta en mi CV.'}

${extra.length ? `Lo que también tengo aunque mi CV todavía no lo diga:\n${list(extra)}\n\n` : ''}${gaps.length ? `Lo que no cumplo o mi CV no refleja:\n${list(gaps)}` : 'No ha detectado requisitos sin cubrir.'}`;

  prompts.push({
    id: 'cover',
    group: 'after',
    title: 'Escribir la carta de presentación',
    why: 'Parte de los requisitos que sí cumples y trata con honestidad los que no.',
    text: `Eres un consultor de selección. Vas a ayudarme a escribir una carta de presentación para una oferta concreta, sin faltar a la verdad.

${picture}

## Cómo quiero que trabajes
1. Antes de escribir, pregúntame en un solo mensaje: por qué me interesan este puesto y esta empresa, y de qué logro relacionado con la oferta estoy más satisfecho.
2. Con mis respuestas, escribe la carta: entre 200 y 280 palabras, en tres o cuatro párrafos.
   - Empieza por el puesto y un motivo concreto, no por una fórmula de cortesía.
   - En el centro, dos o tres requisitos de la oferta que cumplo, cada uno con un hecho o una cifra de mi CV.
   - Si me falta un requisito importante, dilo en una frase y añade qué tengo que lo compensa o cómo lo estoy adquiriendo. No lo escondas ni lo inventes.
   - Cierra con disponibilidad para una entrevista, sin adornos.
3. Dame además una versión de cuatro o cinco líneas para el campo de texto de un formulario o un mensaje de LinkedIn.

## Reglas
- No inventes experiencia, cifras, títulos ni motivos. Si te falta un dato, pregúntamelo.
- Nada de fórmulas hechas («me dirijo a ustedes», «soy una persona proactiva y dinámica»).
- No repitas el CV: la carta explica por qué encajo, no enumera todo lo que he hecho.
- Escribe en el idioma de la oferta.

${data}`,
  });

  prompts.push({
    id: 'interview',
    group: 'after',
    title: 'Preparar la entrevista',
    why: 'Las preguntas más probables, con especial atención a lo que la oferta pide y tú no tienes.',
    text: `Eres un entrevistador con experiencia en selección para este tipo de puesto. Vas a ayudarme a preparar la entrevista de una oferta concreta.

${picture}

## Cómo quiero que trabajes
1. Dame las ocho preguntas más probables: tres técnicas sobre los requisitos principales de la oferta, tres sobre mi experiencia y dos sobre lo que me falta.
2. Para cada una, propón un esquema de respuesta con el método STAR (situación, tarea, acción, resultado) usando solo hechos de mi CV. Marca con [DATO] lo que tenga que completar yo.
3. Para cada requisito que no cumplo, escribe una respuesta honesta de tres frases: qué sé de verdad, qué tengo que se le parece y cómo pienso cubrirlo.
4. Sugiere cinco preguntas que puedo hacer yo al final y que demuestren que he leído la oferta.
5. Después hazme un simulacro: pregúntame de una en una, espera mi respuesta y dime qué mejorarías antes de pasar a la siguiente.

## Reglas
- No inventes experiencia ni cifras: si falta un dato, pregúntamelo.
- Respuestas pensadas para decir en voz alta, de menos de dos minutos cada una.
- Trabaja en el idioma de la oferta.

${data}`,
  });

  const manual = report.leg.checks.filter((c) => c.status !== 'ok').map((c) => ({ title: c.title, detail: c.detail }));
  return { prompts, manual };
}
