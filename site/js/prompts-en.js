// Los mensajes para la IA en inglés. Misma estructura que los de prompts.js, escritos
// directamente en inglés (no traducidos frase a frase) para que la IA responda en ese idioma.

import { CV_START, CV_END_EN as CV_END } from './aitext.js';

const NO_BLANKS = 'do not leave gaps, square brackets, “XX” or notes for me to fill in';

const NO_QUESTIONS = `Do not ask me questions or ask for confirmation: reply straight away with the finished result, ready to use as it is. If a piece of information is missing (a figure, a result, where I used something), do not make it up and do not ask for it: write the sentence without it. And ${NO_BLANKS}.`;

const list = (items) => items.map((i) => `- ${i}`).join('\n');
const tag = (k) => `${k.label}${k.mode === 'must' ? ' (required)' : k.mode === 'nice' ? ' (nice to have)' : ''}`;

/** How to tell the AI about a requirement that is a fact (language, years, degree). */
function factLine(k) {
  if (k.type === 'lang') return `${k.label}: my CV shows a lower level or does not mention the language`;
  if (k.type === 'exp') return `${k.label}: the dates in my CV add up to less time`;
  if (k.type === 'edu') return `${k.label}: my CV does not show a qualification at that level`;
  return tag(k);
}

/**
 * @param {object} report informe de analyze()
 * @param {object} ctx el mismo contexto que recibe buildPrompts()
 * @param {object} diagnosis lo que hay que contarle a la IA (ver diagnose() en prompts.js)
 */
export function buildPromptsEn(report, ctx, diagnosis) {
  const direct = ctx.direct !== false;
  const generic = Boolean(ctx.generic);
  // Con oferta delante se habla de «the job ad»; sin ella, de lo que suele pedirse para el puesto.
  const og = (withAd, general) => (generic ? general : withAd);
  const details = ctx.details || {};
  const { have, partial, lack, pending, unread, listOnly } = diagnosis;
  const ex = report.qual.examples || {};
  const status = Object.fromEntries(report.qual.checks.map((c) => [c.id, c.status]));

  const ROLE = `You are a recruitment consultant with experience in hiring processes that screen applications with an ATS (applicant tracking system). ${og(
    'You are going to help me tailor my CV to a specific job ad without bending the truth.',
    'You are going to help me prepare my CV for job ads for one role in general, without bending the truth. There is no specific job ad: it has to work for most ads for that role.')}`;

  const RULES = `## Rules
- Do not invent experience, figures, qualifications, dates, language levels or tools. ${direct ? 'If a piece of information is missing, write the sentence without it: do not leave gaps or square brackets.' : 'If a piece of information is missing, ask me.'} If you are not sure something is true, leave it out.
- A CV with something false in it works against me: I can be asked about it in the interview. I would rather have a CV that fits less well and is true.
- Use the terms ${og('exactly as the job ad writes them', 'as job ads for this role usually write them')} when they describe something I have really done.
- Each keyword must appear inside a sentence that explains where I applied it, not only in a list, and no more than two or three times in the whole CV.
- ATS-readable format: a single column, no tables, no icons or images, standard headings (Professional Summary, Work Experience, Education, Skills, Languages) and dates in the same format throughout the document.
${og('- Write in the language of the job ad.', '- Write in the language of my CV.\n- Do not mention any company or tailor the CV to one particular ad.')}`;

  const jd = ctx.jdText ? ctx.jdText.trim() : og('[Paste the full text of the job ad here]', '[Paste the list of what is usually asked for here]');
  const cv = ctx.cvText ? ctx.cvText.trim() : '[Paste the full text of your CV here]';
  const data = `## Role
${ctx.title || '[Job title]'}

## ${og('Job ad', 'What job ads for this role usually ask for (indicative list)')}
"""
${jd}
"""

## My current CV
"""
${cv}
"""`;

  // Tras los textos largos de la oferta y el CV se repite la instrucción: es lo último que lee la IA.
  const closing = (what) => (direct ? `\n\n## Important\nDo not ask me questions or ask for confirmation, and do not leave gaps or square brackets to fill in. Reply now directly with ${what}.` : '');
  const prompts = [];
  const titleMissing = ctx.title && report.match.title !== null && report.match.title < 1;
  const owned = (k) => `${factLine(k)}${(details[k.id] || '').trim() ? `. Where I have used it: ${details[k.id].trim()}` : ''}`;
  const asked = og('The job ad asks for it', 'It is usually asked for');

  const truth = [];
  if (have.length) {
    truth.push(`${asked}, I HAVE IT and my CV does not say so. ${direct
      ? 'Add it: if I tell you where I have used it, or it clearly fits one of the jobs in my CV, write it there; otherwise put it only under Skills'
      : 'Ask me where I have used it and write it up'}:\n${list(have.map(owned))}`);
  }
  if (partial.length) truth.push(`${asked} and I only have it AT A BASIC LEVEL or from training. Include it at that level, under Skills or Education, never as professional experience:\n${list(partial.map(owned))}`);
  if (lack.length) truth.push(`${asked} and I DO NOT HAVE IT. Do not include it under any circumstances, not even in other words:\n${list(lack.map(factLine))}`);
  if (pending.length) {
    truth.push(`${asked}, my CV does not say it and I have not yet confirmed whether I have it. ${direct ? 'Do not add it' : 'Ask me before touching it and do not add it if I say no'}:\n${list(pending.map(factLine))}`);
  }

  // 1. Full review
  const findings = [...truth];
  if (unread.length) findings.push(`Requirements the checker could not assess. Compare them with my CV yourself:\n${list(unread)}`);
  if (listOnly.length) findings.push(`Skills I only mention in a list, without explaining where I used them:\n${list(listOnly.map((k) => k.label))}`);
  const writing = [];
  if (status.numbers && status.numbers !== 'ok') writing.push('hardly any experience sentence includes a figure or a result');
  if (status.verbs && status.verbs !== 'ok') writing.push('many sentences do not start with an action verb');
  if (status.bullets && status.bullets !== 'ok') writing.push('some sentences are too long');
  if ((ex.cliches || []).length) writing.push(`I use generic adjectives (${ex.cliches.join(', ')})`);
  if (writing.length) findings.push(`Wording: ${writing.join('; ')}.`);
  if (titleMissing) findings.push(`The job title (“${ctx.title}”) does not appear word for word in my CV.`);

  const priority = og('what matters most in this job ad', 'what usually matters most in job ads for this role');
  const fullSteps = direct
    ? `1. ${NO_QUESTIONS}
2. Rewrite the whole CV in plain text: put ${priority} first and in more detail, and shorten or remove what adds nothing. It has to be ready to send as it is.
3. Write it between a line that says exactly “${CV_START}” and another that says “${CV_END}”, with no comments of yours inside.
4. After those markers, in a few lines, give me the list of everything you added that was not in my original CV and the requirements I still do not meet.`
    : `1. First ask me, in a single message, the essential questions (eight at most): where I have used what I say I have${pending.length ? ', whether I really have what is still unconfirmed' : ''}, and the facts you need to turn my duties into two or three measurable achievements per job.
2. Wait for my answers. Do not rewrite anything before that.
3. With my answers, rewrite the whole CV in plain text: put ${priority} first and in more detail, and shorten or remove what adds nothing. Write it between a line that says exactly “${CV_START}” and another that says “${CV_END}”, with no comments of yours inside.
4. After those markers, also give me: a table “${og('job ad requirement', 'usual requirement')} → CV sentence that covers it”, the list of everything you added that was not in my original CV, and the requirements I still do not meet with an honest suggestion for handling them in the cover letter or the interview.`;

  prompts.push({
    id: 'full',
    title: og('Tailor the whole CV to this job ad', 'Prepare the CV for job ads for this role'),
    why: direct ? 'A single message with the full diagnosis. The AI returns the CV without asking questions.' : 'A single message with the full diagnosis. The AI asks before writing.',
    text: `${ROLE}

Your main job is to highlight and reorder what I already have that is relevant to ${og('this job ad', 'this role')}, not to add new things.

## Diagnosis so far
An automatic checker has compared my CV with ${og('the job ad', 'an indicative list of what job ads for this role usually ask for')}. Take it as a starting point and correct it if you see it is wrong.

${findings.length ? findings.join('\n\n') : 'It found no major gaps; look only for wording improvements.'}

## How I want you to work
${fullSteps}

${RULES}

${data}${closing('the whole CV between the two markers')}`,
  });

  // 2. What I have and my CV does not say
  const mine = [...have, ...partial, ...pending];
  const term = og('using the term from the job ad', 'using the term job ads usually use');
  if (mine.length) {
    const things = mine.length === 1 ? 'thing' : 'things';
    prompts.push({
      id: 'missing',
      title: have.length + partial.length && !pending.length
        ? `Reflect the ${mine.length} ${things} I have and my CV does not say`
        : `Go over the ${mine.length} ${things} ${og('the job ad asks for', 'usually asked for')} and my CV does not say`,
      why: `This is what raises the match with ${og('the job ad', 'the role')} the most, as long as it is true.`,
      text: `${ROLE}

${truth.join('\n\n')}

## How I want you to work
${direct
    ? `1. ${NO_QUESTIONS}
2. For each thing I say I have, give me the exact sentence in my CV you would change and your proposal, ${term}.`
    : `1. Ask me, in a single message, about each thing I say I have${pending.length ? ' or that is still unconfirmed' : ''}: in which job I used it and what for.
2. With my answers, give me the exact sentence in my CV you would change and your proposal, ${term}.`}
3. What I only have at a basic level or from training, say so in the sentence (“basic knowledge of…”, “training in…”).
4. What I do not have, leave out. Tell me how much it ${og('weighs in this job ad', 'usually weighs for this role')} and whether there is something I do have that makes up for it.

${RULES}

${data}${closing('the proposed sentences')}`,
    });
  }

  // 3. Skills with no context
  if (listOnly.length) {
    prompts.push({
      id: 'context',
      title: 'Give context to skills that are only in a list',
      why: 'A skill inside an achievement counts for more than the same word on its own in a list.',
      text: `${ROLE}

In my CV these skills only appear inside a list, without showing where I applied them:
${list(listOnly.map((k) => k.label))}

${direct
    ? `${NO_QUESTIONS}
For each one, find in my experience the job where it fits most clearly and rewrite one bullet point of that job so the skill appears inside a specific achievement. If it does not clearly fit any of them, tell me instead of forcing it.`
    : 'Ask me, in a single message, in which job I used each one and what I achieved with it. Then rewrite one bullet point of that job so the skill appears inside a specific achievement.'} Keep the skills list as well.

${RULES}

${data}${closing('the rewritten bullet points')}`,
    });
  }

  // 4. Measurable achievements
  if (status.numbers && status.numbers !== 'ok') {
    const samples = (ex.noNumbers || []).length ? `\nSome sentences in my CV with no figures at all:\n${list(ex.noNumbers)}\n` : '';
    prompts.push({
      id: 'numbers',
      title: 'Turn duties into achievements with figures',
      why: 'Recruiters and ranking systems value results, not lists of duties.',
      text: `${ROLE}

My experience sentences describe duties but hardly include any measurable results.
${samples}
## How I want you to work
${direct
    ? `1. ${NO_QUESTIONS}
2. Rewrite each bullet point of my experience like this: action verb + what I did + with which tool + result. Two lines at most. Use only the figures already in my CV; where there are none, describe the result in words.
3. After the bullet points, in a separate short list, tell me which figures would be worth adding if I have them (volume, frequency, time saved, percentage improvement, money, number of users or team size).`
    : `1. Go through my experience job by job and ask me, in a single message, for the facts you need: volume, frequency, time saved, percentage improvement, money, number of users or team size.
2. With my answers, rewrite each bullet point like this: action verb + what I did + with which tool + measurable result. Two lines at most.
3. If I do not have an exact figure, suggest a cautious estimate and mark it so I can confirm it.`}
4. Leave three to five bullet points per job, with the ones most relevant to ${og('this job ad', 'this role')} first.

${RULES}

${data}${closing('the rewritten bullet points')}`,
    });
  }

  // 5. Wording
  const styleIssue = (status.verbs && status.verbs !== 'ok') || (status.bullets && status.bullets !== 'ok') || (ex.cliches || []).length;
  if (styleIssue) {
    const samples = [...(ex.weakStart || []), ...(ex.long || [])].slice(0, 6);
    prompts.push({
      id: 'style',
      title: 'Improve the wording of the bullet points',
      why: 'Short sentences that start with the action read better, for a machine too.',
      text: `${ROLE}

Review the wording of my work experience without changing the facts:
- Start each bullet point with an action verb in the past tense (“Developed”, “Reduced”, “Coordinated”). Remove openings such as “Responsible for” or “In charge of”.
- Split sentences longer than two lines.
${(ex.cliches || []).length ? `- Replace these generic adjectives with a fact that proves them, or remove them: ${ex.cliches.join(', ')}.\n` : ''}${samples.length ? `\nSentences to review first:\n${list(samples)}\n` : ''}
${direct ? 'Do not ask me questions. ' : ''}Give me each original sentence next to your proposal so I can compare them.

${RULES}

${data}${closing('the proposed sentences')}`,
    });
  }

  // 6. Professional summary
  if (ctx.title && (report.match.title === null || report.match.title < 1)) {
    prompts.push({
      id: 'summary',
      title: 'Write a professional summary aimed at the role',
      why: 'The job title does not appear in your CV and it is one of the terms most used for filtering.',
      text: `${ROLE}

Write a professional summary of three or four lines to head my CV, aimed at the role “${ctx.title}”.
- If my experience justifies it, include the job title exactly as ${og('it appears in the job ad', 'I wrote it above')}. If not, use the closest real title I have held${direct ? '' : ' and ask me first'}.
- Mention my years of experience, my two or three strengths most relevant to ${og('this job ad', 'this role')} and one specific achievement already in my CV.
- No generic adjectives.
${direct ? 'Do not ask me questions. ' : ''}Give me three versions to choose from.

${RULES}

${data}${closing('the three versions of the summary')}`,
    });
  }

  // 7 and 8. What comes after the CV: cover letter and interview.
  const skip = new Set(ctx.ignored || []);
  const covered = report.match.keywords.filter((k) => !skip.has(k.id) && !k.neutral && k.found).sort((a, b) => b.weight - a.weight).slice(0, 8).map((k) => k.label);
  const gaps = [...lack, ...pending].slice(0, 10).map(factLine);
  const extra = [...have, ...partial].slice(0, 8).map(owned);
  const picture = `${covered.length ? `What a checker sees that I do meet:\n${list(covered)}` : `A checker found none of ${og('the job ad requirements', 'the usual requirements for the role')} in my CV.`}

${extra.length ? `What I also have even though my CV does not say it yet:\n${list(extra)}\n\n` : ''}${gaps.length ? `What I do not meet or my CV does not reflect:\n${list(gaps)}` : 'It found no uncovered requirements.'}`;

  if (!generic) {
    prompts.push({
      id: 'cover',
      group: 'after',
      title: 'Write the cover letter',
      why: 'It builds on the requirements you do meet and deals honestly with the ones you do not.',
      text: `You are a recruitment consultant. You are going to help me write a cover letter for a specific job ad, without bending the truth.

${picture}

## How I want you to work
${direct
    ? `1. Do not ask me questions: write the letter straight away, ready to send. Take the reason for my interest from what the job ad says and how it connects with my experience; do not invent personal reasons and ${NO_BLANKS}.`
    : '1. Before writing, ask me in a single message: why this job and this company interest me, and which achievement related to the job ad I am proudest of.'}
2. ${direct ? 'Write' : 'With my answers, write'} the letter: between 200 and 280 words, in three or four paragraphs.
   - Start with the job and a specific reason, not with a polite formula.
   - In the middle, two or three requirements from the job ad that I meet, each with a fact or a figure from my CV.
   - If I am missing an important requirement, say so in one sentence and add what I have that makes up for it or how I am acquiring it. Do not hide it and do not invent it.
   - Close with availability for an interview, no frills.
3. Also give me a four- or five-line version for a form text field or a LinkedIn message.

## Rules
- Do not invent experience, figures, qualifications or reasons. ${direct ? 'If a piece of information is missing, write without it: do not leave gaps or square brackets.' : 'If a piece of information is missing, ask me.'}
- No stock phrases (“I am writing to express my interest”, “I am a proactive and dynamic person”).
- Do not repeat the CV: the letter explains why I fit, it does not list everything I have done.
- Write in the language of the job ad.

${data}${closing('the letter')}`,
    });
  }

  prompts.push({
    id: 'interview',
    group: 'after',
    title: 'Prepare for the interview',
    why: `The most likely questions, with special attention to what ${og('the job ad asks for', 'is usually asked for')} and you do not have.`,
    text: `You are an interviewer with experience hiring for this kind of role. You are going to help me ${og('prepare for the interview for a specific job ad', 'prepare for interviews for this role in general')}.

${picture}

## How I want you to work
1. Give me the eight most likely questions: three technical ones about ${og('the main requirements of the job ad', 'the usual requirements for the role')}, three about my experience and two about what I am missing.
2. For each one, suggest an answer outline using the STAR method (situation, task, action, result) using only facts from my CV.${direct ? '' : ' Mark with [FACT] anything I need to fill in myself.'}
3. For each requirement I do not meet, write an honest three-sentence answer: what I really know, what I have that is similar and how I plan to cover it.
4. Suggest five questions I can ask at the end that ${og('show I have read the job ad', 'show interest in the role')}.
5. ${direct ? 'Do not ask me questions now: deliver everything at once. At the end, offer to run a mock interview if I ask for it: you ask one question at a time and tell me what to improve.' : 'Then run a mock interview: ask me one question at a time, wait for my answer and tell me what you would improve before moving on to the next.'}

## Rules
- Do not invent experience or figures: ${direct ? 'if a fact is missing, do not use it' : 'if a fact is missing, ask me'}.
- Answers meant to be said out loud, under two minutes each.
- Work in the language of ${og('the job ad', 'my CV')}.

${data}${closing('the full preparation')}`,
  });

  return prompts;
}
