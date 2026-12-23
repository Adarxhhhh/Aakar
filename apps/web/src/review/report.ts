/**
 * A review written out to keep or print (section 9.4): as Markdown, and as one page of HTML that has
 * no script in it and takes nothing from anywhere. Every word in a review may have come from a chat
 * window or from a file, so the HTML escapes all of it.
 */
import { eventOf, stepEvents, type Finding, type StepEvent } from './events.ts';
import type { ReviewRecord } from './record.ts';
import { readiness, statusOf } from './score.ts';

/** Says a thing the way the app does: a key in the locale file, and the words to put in it. */
export type Say = (key: string, values?: Record<string, string | number>) => string;

/** Plain pieces both forms are made from. */
export type Block =
  | { kind: 'title'; text: string }
  | { kind: 'meta'; text: string }
  | { kind: 'heading'; level: 2 | 3 | 4; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'list'; ordered?: boolean; items: string[] };

const flat = (words: string): string => words.replace(/\s+/g, ' ').trim();

/** Pieces run together as sentences, without a full stop doubled where one already ends. */
const sentences = (parts: readonly string[]): string =>
  flat(
    parts
      .filter(Boolean)
      .map((part) => (/[.!?…”"]$/.test(flat(part)) ? flat(part) : `${flat(part)}.`))
      .join(' '),
  );

function findings(items: readonly Finding[], say: Say): string[] {
  return items.map((item) => {
    const severity = say(`feedback.severity.${item.severity}`);
    return flat([`${severity}: ${item.title}`, item.detail].filter(Boolean).join('. '));
  });
}

function stepBlocks(step: StepEvent, record: ReviewRecord, say: Say): Block[] {
  const title = record.input.framework.steps.find((one) => one.id === step.stepId)?.title ?? step.stepId;
  const score = record.scores.steps[step.stepId] ?? 0;
  const status = say(`feedback.status.${statusOf(step.coverage, score)}`);
  const criteria = record.input.rubric[step.stepId]?.criteria ?? [];
  const blocks: Block[] = [
    {
      kind: 'heading',
      level: 3,
      text: `${title} (${status}, ${say('feedback.outOf4', { score: Math.round(score * 10) / 10 })})`,
    },
  ];
  if (step.summary) blocks.push({ kind: 'text', text: step.summary });
  const list = (name: string, items: string[]) => {
    if (items.length) blocks.push({ kind: 'heading', level: 4, text: say(name) }, { kind: 'list', items });
  };
  list(
    'feedback.didWell',
    step.didWell.map((point) => flat(point.text)),
  );
  list('feedback.gaps', findings(step.gaps, say));
  list(
    'feedback.suggest',
    step.suggestions.map((one) => {
      const kind = say(`feedback.kind.${one.kind}`);
      return sentences([
        `${one.title} (${kind}, ${say('feedback.priority', { priority: one.priority })})`,
        one.why,
        one.how,
        one.tradeoffs ? say('feedback.tradeoffs', { words: one.tradeoffs }) : '',
        record.addressed.includes(one.id) ? say('report.addressed') : '',
      ]);
    }),
  );
  list('feedback.followUps', step.followUps.map(flat));
  list(
    'feedback.criteria',
    step.criteria.map((one) =>
      sentences([
        `${criteria.find((c) => c.id === one.id)?.label ?? one.id}: ${say('feedback.outOf4', { score: one.score })}`,
        one.evidence,
      ]),
    ),
  );
  return blocks;
}

/** The whole review as pieces, in the order the panel shows them. */
export function reportBlocks(record: ReviewRecord, say: Say): Block[] {
  const { input, scores, events, engine } = record;
  const overall = eventOf(events, 'overall');
  const cross = eventOf(events, 'cross');
  const title = input.problem.title || say('report.untitled');
  const readinessWords = say(`feedback.readiness.${readiness(scores.overall)}`);
  const blocks: Block[] = [
    { kind: 'title', text: say('report.title', { title }) },
    {
      kind: 'meta',
      text: [say(`feedback.engine.${engine}`), record.model, new Date(record.createdAt).toLocaleString('en')]
        .filter(Boolean)
        .join(' · '),
    },
    {
      kind: 'text',
      text: `${readinessWords}: ${say('feedback.outOf100', { score: scores.overall })}`,
    },
  ];
  if (overall?.summary) blocks.push({ kind: 'text', text: overall.summary });
  if (overall?.strengths.length) {
    blocks.push(
      { kind: 'heading', level: 2, text: say('feedback.strengths') },
      { kind: 'list', items: overall.strengths },
    );
  }
  if (overall?.priorities.length) {
    const named = (id: string) => input.framework.steps.find((one) => one.id === id)?.title ?? id;
    blocks.push(
      { kind: 'heading', level: 2, text: say('feedback.priorities') },
      {
        kind: 'list',
        ordered: true,
        items: overall.priorities.map((one) => sentences([`${named(one.stepId)}: ${one.title}`, one.why])),
      },
    );
  }
  const order = input.framework.steps.map((one) => one.id);
  const steps = stepEvents(events).sort((a, b) => order.indexOf(a.stepId) - order.indexOf(b.stepId));
  if (steps.length) blocks.push({ kind: 'heading', level: 2, text: say('report.steps') });
  for (const step of steps) blocks.push(...stepBlocks(step, record, say));
  if (cross && cross.inconsistencies.length + cross.risks.length > 0) {
    blocks.push(
      { kind: 'heading', level: 2, text: say('feedback.across') },
      { kind: 'list', items: findings([...cross.inconsistencies, ...cross.risks], say) },
    );
  }
  if (cross?.unclear.length) {
    blocks.push(
      { kind: 'heading', level: 2, text: say('feedback.unclear') },
      { kind: 'list', items: cross.unclear.map(flat) },
    );
  }
  return blocks;
}

/** Markdown has a few characters that start something; a review's words are not meant to. */
const escapeMarkdown = (words: string): string => words.replace(/[\\`*_{}[\]<>#|]/g, String.raw`\$&`);

export function reviewMarkdown(record: ReviewRecord, say: Say): string {
  const lines: string[] = [];
  for (const block of reportBlocks(record, say)) {
    const text = 'text' in block ? escapeMarkdown(block.text) : '';
    if (block.kind === 'title') lines.push(`# ${text}`, '');
    else if (block.kind === 'meta') lines.push(`_${text}_`, '');
    else if (block.kind === 'heading') lines.push(`${'#'.repeat(block.level)} ${text}`, '');
    else if (block.kind === 'text') lines.push(text, '');
    else {
      block.items.forEach((item, i) => {
        const mark = block.ordered ? `${i + 1}.` : '-';
        lines.push(`${mark} ${escapeMarkdown(item)}`);
      });
      lines.push('');
    }
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

export const escapeHtml = (words: string): string =>
  words.replace(/[&<>"']/g, (ch) => `&#${ch.codePointAt(0)};`);

const STYLE = `
body{font:16px/1.5 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1b1b1f}
h1{font-size:1.6rem}h2{font-size:1.3rem;margin-top:2rem;border-bottom:1px solid #ccc}
h3{font-size:1.1rem;margin-top:1.5rem}h4{font-size:1rem;margin:1rem 0 .25rem}
.meta{color:#555}li{margin:.25rem 0}
@media print{body{margin:0;max-width:none}h2,h3,h4{break-after:avoid}li{break-inside:avoid}}
`;

/** One self-contained page, laid out to print. */
export function reviewHtml(record: ReviewRecord, say: Say): string {
  const body = reportBlocks(record, say)
    .map((block) => {
      if (block.kind === 'list') {
        const tag = block.ordered ? 'ol' : 'ul';
        const items = block.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
        return `<${tag}>${items}</${tag}>`;
      }
      const text = escapeHtml(block.text);
      if (block.kind === 'title') return `<h1>${text}</h1>`;
      if (block.kind === 'meta') return `<p class="meta">${text}</p>`;
      if (block.kind === 'heading') return `<h${block.level}>${text}</h${block.level}>`;
      return `<p>${text}</p>`;
    })
    .join('\n');
  const title = escapeHtml(
    say('report.title', { title: record.input.problem.title || say('report.untitled') }),
  );
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
${body}
</body>
</html>
`;
}
