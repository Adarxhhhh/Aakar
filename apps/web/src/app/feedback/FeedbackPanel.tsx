/** The feedback tab (section 9.4). */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import checkMessages from '../../data/check-messages.json';
import { PROBLEMS } from '../../interview/library';
import { eventOf, stepEvents, type Finding, type StepEvent } from '../../review/events';
import type { ReviewRecord } from '../../review/record';
import { readiness, statusOf } from '../../review/score';
import app from '../App.module.css';
import interview from '../interview/interview.module.css';
import styles from './feedback.module.css';
import { CompareView } from './CompareView';
import { useLocalModel } from '../localmodel/useLocalModel';
import { canPickFolder } from './packet';
import { isSample } from '../../review/sampleMark';
import type { Reviews } from './useReviews';

interface Shared {
  editor: Editor;
  reviews: Reviews;
  record: ReviewRecord;
}

/** The ids on a review whose elements have since been deleted, as one string so that it can be compared. */
function removedKey(editor: Editor, { ids }: ReviewRecord): string {
  return Object.entries(ids)
    .filter(([, element]) => {
      const found = editor.engine.get(element);
      return !found || found.isDeleted;
    })
    .map(([id]) => id)
    .join(' ');
}

/** How a chip speaks of an element: its id, and its words if it has any. */
function labelOf({ input }: ReviewRecord, id: string): string {
  const { nodes, edges, zones, annotations } = input.graph;
  const node = nodes.find((one) => one.id === id);
  if (node) return node.label;
  const edge = edges.find((one) => one.id === id);
  if (edge) return edge.label ?? '';
  return zones.find((one) => one.id === id)?.name ?? annotations.find((one) => one.id === id)?.text ?? '';
}

/** The last thing in the tab: a folder to take to a chat window of the person's own. */
function ChatPacket({ reviews }: Readonly<{ reviews: Reviews }>) {
  const { t } = useTranslation();
  return (
    <section className={styles.overview} aria-label={t('packet.title')}>
      <h3>{t('packet.title')}</h3>
      <p>{t('packet.explain')}</p>
      <div className={styles.row}>
        {canPickFolder() && (
          <button type="button" className={app.button} onClick={() => void reviews.saveForChat('folder')}>
            {t('packet.folder')}
          </button>
        )}
        <button type="button" className={app.button} onClick={() => void reviews.saveForChat('zip')}>
          {t('packet.zip')}
        </button>
      </div>
      <p className={interview.note}>{t('packet.privacy')}</p>
    </section>
  );
}

/** Feedback that a model or a person's chat wrote, as against the built-in check or a hand-written sample. */
const writtenByAnother = (record: ReviewRecord) =>
  record.engine === 'local' || (record.engine === 'manual' && !isSample(record));

function Chips({ reviews, record, targets }: Readonly<Shared & { targets?: readonly string[] }>) {
  const { t } = useTranslation();
  if (!targets?.length) {
    // A comment written by a model or a chat says where it is on the board, or says that it is not (section 15.4, item 9).
    return writtenByAnother(record) ? (
      <span className={styles.notShown}>{t('feedback.notShown')}</span>
    ) : null;
  }
  const clear = () => reviews.highlight(record, []);
  return (
    <span className={styles.chips}>
      {targets.map((id) => {
        const words = labelOf(record, id).replace(/\s+/g, ' ').slice(0, 30);
        return (
          <button
            key={id}
            type="button"
            className={styles.chip}
            aria-label={t('feedback.show', { id, words })}
            onClick={() => reviews.locate(record, [id])}
            onMouseEnter={() => reviews.highlight(record, [id])}
            onMouseLeave={clear}
            onFocus={() => reviews.highlight(record, [id])}
            onBlur={clear}
          >
            {words ? `${id} ${words}` : id}
          </button>
        );
      })}
    </span>
  );
}

function Findings({ items, ...shared }: Readonly<Shared & { items: readonly Finding[] }>) {
  const { t } = useTranslation();
  return (
    <ul className={styles.list}>
      {items.map((item) => (
        <li key={item.id}>
          <span className={styles.severity} data-severity={item.severity}>
            {t(`feedback.severity.${item.severity}`)}
          </span>{' '}
          <strong>{item.title}</strong>
          {item.detail && <p className={interview.note}>{item.detail}</p>}
          <Chips {...shared} targets={item.targets} />
        </li>
      ))}
    </ul>
  );
}

function Suggestions({ step, ...shared }: Readonly<Shared & { step: StepEvent }>) {
  const { t } = useTranslation();
  const { record, reviews, editor } = shared;
  const readOnly = useSyncExternalStore(editor.subscribe, () => editor.ui().readOnly);
  const gone = useSyncExternalStore(editor.subscribe, () => removedKey(editor, record));
  const removed = new Set(gone.split(' '));
  const numbers = new Map(reviews.pins.map((pin) => [pin.id, pin.number]));
  return (
    <ul className={styles.list}>
      {step.suggestions.map((one) => {
        const done = record.addressed.includes(one.id);
        const pin = numbers.get(one.id);
        const missing = (one.targets ?? []).filter((id) => removed.has(id));
        return (
          <li key={one.id} data-done={done || undefined} data-suggestion={one.id}>
            {pin !== undefined && reviews.pinsOn && (
              <span
                className={styles.pinNumber}
                role="img"
                aria-label={t('feedback.pinNumber', { number: pin })}
              >
                {pin}
              </span>
            )}
            <strong>{one.title}</strong>
            <span className={interview.note}>
              {' '}
              {t(`feedback.kind.${one.kind}`)} · {t('feedback.priority', { priority: one.priority })}
            </span>
            {one.why && <p>{one.why}</p>}
            {one.how && <p>{one.how}</p>}
            {one.tradeoffs && <p>{t('feedback.tradeoffs', { words: one.tradeoffs })}</p>}
            <Chips {...shared} targets={one.targets} />
            {missing.length > 0 && <p className={styles.removed}>{t('feedback.targetRemoved')}</p>}
            <span className={styles.row}>
              {one.targets && (
                <button
                  type="button"
                  className={app.button}
                  onClick={() => reviews.locate(record, one.targets!)}
                >
                  {t('feedback.locate')}
                </button>
              )}
              <button
                type="button"
                className={app.button}
                disabled={readOnly}
                onClick={() => reviews.addNote(record, one)}
              >
                {t('feedback.stickyNote')}
              </button>
              <label className={app.check}>
                <input
                  type="checkbox"
                  checked={done}
                  onChange={(event) => void reviews.setAddressed(record, one.id, event.target.checked)}
                />
                {t('feedback.addressed')}
              </label>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function StepCard({
  step,
  title,
  open,
  onToggle,
  ...shared
}: Readonly<Shared & { step: StepEvent; title: string; open: boolean; onToggle: (open: boolean) => void }>) {
  const { t } = useTranslation();
  const { record } = shared;
  const score = record.scores.steps[step.stepId] ?? 0;
  const status = statusOf(step.coverage, score);
  const criteria = record.input.rubric[step.stepId]?.criteria ?? [];
  return (
    <details
      className={styles.card}
      data-step={step.stepId}
      open={open}
      onToggle={(event) => onToggle(event.currentTarget.open)}
    >
      <summary>
        <strong>{title}</strong>
        <span className={styles.status} data-status={status}>
          {t(`feedback.status.${status}`)}
        </span>
        <span className={interview.note}>
          {t('feedback.outOf4', { score: Math.round(score * 10) / 10 })}
          {step.suggestions.length > 0 &&
            ` · ${t('feedback.suggestions', { count: step.suggestions.length })}`}
        </span>
      </summary>
      {step.summary && <p>{step.summary}</p>}
      {step.didWell.length > 0 && (
        <>
          <h4>{t('feedback.didWell')}</h4>
          <ul className={styles.list}>
            {step.didWell.map((point) => (
              <li key={point.text}>
                {point.text}
                <Chips {...shared} targets={point.targets} />
              </li>
            ))}
          </ul>
        </>
      )}
      {step.gaps.length > 0 && (
        <>
          <h4>{t('feedback.gaps')}</h4>
          <Findings {...shared} items={step.gaps} />
        </>
      )}
      {step.suggestions.length > 0 && (
        <>
          <h4>{t('feedback.suggest')}</h4>
          <Suggestions {...shared} step={step} />
        </>
      )}
      {step.followUps.length > 0 && (
        <details>
          <summary>{t('feedback.followUps')}</summary>
          <ul>
            {step.followUps.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
        </details>
      )}
      <h4>{t('feedback.criteria')}</h4>
      <ul className={styles.criteria}>
        {step.criteria.map((criterion) => (
          <li key={criterion.id}>
            <span>{criteria.find((one) => one.id === criterion.id)?.label ?? criterion.id}</span>
            <span className={interview.note}>{t('feedback.outOf4', { score: criterion.score })}</span>
            <span className={styles.bar} aria-hidden="true">
              <span style={{ width: `${criterion.score * 25}%` }} />
            </span>
            <span className={`${interview.note} ${styles.wide}`}>{criterion.evidence}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ReviewView({
  editor,
  reviews,
  record,
  problemId,
  onLocal,
}: Readonly<Shared & { problemId: string | undefined; onLocal: (record: ReviewRecord) => void }>) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const root = useRef<HTMLDivElement>(null);
  const shared = { editor, reviews, record };
  const { events, scores, input, engine } = record;
  const sample = isSample(record);
  const steps = stepEvents(events);
  const overall = eventOf(events, 'overall');
  const cross = eventOf(events, 'cross');
  const notes = PROBLEMS.find((one) => one.id === problemId)?.referenceNotes;
  const noMeaning =
    eventOf(events, 'meta')?.assumptions.includes(checkMessages.assumptions.noMeaning) ?? false;
  const titleOf = (stepId: string) =>
    input.framework.steps.find((step) => step.id === stepId)?.title ?? stepId;
  const toggle = (stepId: string, now: boolean) =>
    setOpen((before) => {
      if (before.has(stepId) === now) return before;
      const next = new Set(before);
      if (now) next.add(stepId);
      else next.delete(stepId);
      return next;
    });
  // A pin clicked on the board opens its suggestion and brings it into view.
  const focused = reviews.focus;
  const [opened, setOpened] = useState<typeof focused>(null);
  if (focused && focused !== opened) {
    setOpened(focused);
    const stepId = steps.find((one) => one.suggestions.some((s) => s.id === focused.suggestion))?.stepId;
    if (stepId) toggle(stepId, true);
  }
  const done = useRef<typeof focused>(null);
  useEffect(() => {
    if (!focused || done.current === focused) return;
    done.current = focused;
    const found = root.current?.querySelector(`[data-suggestion="${CSS.escape(focused.suggestion)}"]`);
    found?.scrollIntoView({ block: 'center' });
    found?.classList.add(styles.picked!);
    reviews.clearFocus();
    // The card has been opened by the time this runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused]);
  const goTo = (stepId: string) => {
    toggle(stepId, true);
    const card = root.current?.querySelector(`[data-step="${CSS.escape(stepId)}"]`);
    card?.querySelector('summary')?.focus();
    card?.scrollIntoView({ block: 'start' });
  };

  return (
    <div ref={root}>
      {engine === 'builtin' && <p className={styles.banner}>{t('feedback.banner')}</p>}
      {engine === 'builtin' && noMeaning && <p className={styles.banner}>{t('feedback.noMeaning')}</p>}
      {engine === 'manual' && !sample && <p className={styles.banner}>{t('feedback.manualBanner')}</p>}
      {sample && <p className={styles.banner}>{t('feedback.sampleBanner')}</p>}
      {engine === 'local' && (
        <p className={styles.banner}>{t('feedback.localBanner', { model: record.model ?? '' })}</p>
      )}
      <section className={styles.overview} aria-label={t('feedback.overview')}>
        <span className={styles.readiness} data-readiness={readiness(scores.overall)}>
          {t(`feedback.readiness.${readiness(scores.overall)}`)}
        </span>
        <p className={styles.score}>{t('feedback.outOf100', { score: scores.overall })}</p>
        <span className={styles.bar} aria-hidden="true">
          <span style={{ width: `${scores.overall}%` }} />
        </span>
        {overall && (
          <>
            <p>{overall.summary}</p>
            {overall.strengths.length > 0 && (
              <>
                <h3>{t('feedback.strengths')}</h3>
                <ul>
                  {overall.strengths.map((strength) => (
                    <li key={strength}>{strength}</li>
                  ))}
                </ul>
              </>
            )}
            {overall.priorities.length > 0 && (
              <>
                <h3>{t('feedback.priorities')}</h3>
                <ol>
                  {overall.priorities.map((priority) => (
                    <li key={`${priority.stepId} ${priority.title}`}>
                      <button type="button" className={styles.link} onClick={() => goTo(priority.stepId)}>
                        {titleOf(priority.stepId)}: {priority.title}
                      </button>
                      <p className={interview.note}>{priority.why}</p>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </>
        )}
      </section>
      {engine === 'builtin' && (
        <p>
          <button
            type="button"
            className={styles.link}
            disabled={reviews.status === 'writing' || reviews.status === 'preparing'}
            onClick={() => onLocal(record)}
          >
            {t('feedback.local')}
          </button>
          <span className={interview.note}> {t('feedback.localAbout')}</span>
        </p>
      )}
      {input.framework.steps
        .filter((one) => input.rubric[one.id])
        .map((one) => {
          const step = steps.find((event) => event.stepId === one.id);
          if (!step) {
            return (
              <section key={one.id} className={styles.card} data-step={one.id}>
                <strong>{one.title}</strong>
                <span className={styles.status} data-status="none">
                  {t('feedback.interruptedChip')}
                </span>
                <p className={interview.note}>{t('feedback.interrupted')}</p>
              </section>
            );
          }
          return (
            <StepCard
              key={step.stepId}
              {...shared}
              step={step}
              title={titleOf(step.stepId)}
              open={open.has(step.stepId)}
              onToggle={(now) => toggle(step.stepId, now)}
            />
          );
        })}
      {cross && cross.inconsistencies.length + cross.risks.length > 0 && (
        <section>
          <h3>{t('feedback.across')}</h3>
          <Findings {...shared} items={[...cross.inconsistencies, ...cross.risks]} />
        </section>
      )}
      {cross && cross.unclear.length > 0 && (
        <section>
          <h3>{t('feedback.unclear')}</h3>
          <ul>
            {cross.unclear.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
        </section>
      )}
      {notes && (
        <details className={styles.card}>
          <summary>
            <strong>{t('feedback.notes')}</strong>
          </summary>
          {(['scaleHints', 'keyChallenges', 'commonDeepDives'] as const).map((part) => (
            <div key={part}>
              <h4>{t(`feedback.${part}`)}</h4>
              <ul>
                {notes[part].map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ))}
        </details>
      )}
      <footer className={interview.note}>
        {[
          t(`feedback.engine.${sample ? 'sample' : engine}`),
          sample ? undefined : record.model,
          record.options &&
            t('feedback.options', {
              tone: t(`preflight.tones.${record.options.tone}`),
              depth: t(`preflight.depths.${record.options.depth}`),
              how: t(record.options.deep ? 'feedback.byStep' : 'feedback.inOne'),
            }),
          new Date(record.createdAt).toLocaleString(),
        ]
          .filter(Boolean)
          .join(' · ')}
      </footer>
    </div>
  );
}

export function FeedbackPanel({
  editor,
  reviews,
  problemId,
  onLocal,
}: Readonly<{
  editor: Editor;
  reviews: Reviews;
  problemId: string | undefined;
  /** Puts a built-in review into words with a local model, setting one up first if need be. */
  onLocal: (record: ReviewRecord) => void;
}>) {
  const { t } = useTranslation();
  const { current, shown, list, status, writing } = reviews;
  const model = useLocalModel().state;
  const readOnly = useSyncExternalStore(editor.subscribe, () => editor.ui().readOnly);
  const [comparing, setComparing] = useState(false);
  // Comparing needs two reviews; with fewer, it is back to the one.
  const comparable = list.length > 1 && current !== null;

  // No outline is left behind when the tab is closed with the pointer over a chip.
  useEffect(() => () => editor.highlight([]), [editor]);

  return (
    <>
      <div className={styles.row}>
        <button
          type="button"
          className={app.button}
          disabled={status === 'preparing' || status === 'writing' || readOnly}
          onClick={() => void reviews.startSelfReview()}
        >
          {t('selfReview.open')}
        </button>
        {list.length > 1 && (
          <label className={styles.choose}>
            <span className={interview.hidden}>{t('feedback.choose')}</span>
            <select
              className={interview.input}
              value={current?.id}
              onChange={(event) => reviews.choose(event.target.value)}
            >
              {list.map((one, i) => (
                <option key={one.id} value={one.id}>
                  {t('feedback.entry', {
                    number: i + 1,
                    engine: t(`feedback.engine.${isSample(one) ? 'sample' : one.engine}`),
                    score: one.scores.overall,
                  })}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {/* Read out as it changes, without moving focus. */}
      <output aria-live="polite" className={styles.state}>
        {status === 'preparing' && t('feedback.loading')}
        {status === 'empty' && t('feedback.empty')}
        {status === 'failed' && t('feedback.failed')}
        {status === 'cancelled' && t('feedback.cancelled')}
        {status === 'localFailed' && t('feedback.localFailed')}
        {status === 'localNone' && t('feedback.localNone')}
        {status === 'writing' &&
          (model.phase === 'waking' || !writing?.total
            ? t('feedback.waking')
            : t('feedback.writing', { n: writing.n, total: writing.total, model: writing.model ?? '' }))}
        {status === 'unsaved' && t('feedback.unsaved')}
        {status === 'complete' && current && t('feedback.ready', { score: current.scores.overall })}
      </output>
      {(status === 'preparing' || status === 'writing') && (
        <button type="button" className={app.button} onClick={reviews.cancel}>
          {t(status === 'writing' ? 'feedback.writingCancel' : 'feedback.cancel')}
        </button>
      )}
      {!current && status === 'idle' && (
        <>
          <p className={interview.note}>{t('feedback.none')}</p>
          <button type="button" className={app.primary} onClick={() => void reviews.submit()}>
            {t('feedback.submit')}
          </button>
        </>
      )}
      {current && (
        <div className={styles.row}>
          {reviews.pins.length > 0 && (
            <button
              type="button"
              className={app.button}
              aria-pressed={reviews.pinsOn}
              onClick={() => reviews.setPinsOn(!reviews.pinsOn)}
            >
              {t(reviews.pinsOn ? 'feedback.hidePins' : 'feedback.showPins')}
            </button>
          )}
          {comparable && !comparing && (
            <button type="button" className={app.button} onClick={() => setComparing(true)}>
              {t('compare.start')}
            </button>
          )}
          <button type="button" className={app.button} onClick={() => reviews.exportReview(current, 'md')}>
            {t('feedback.exportMarkdown')}
          </button>
          <button type="button" className={app.button} onClick={() => reviews.exportReview(current, 'html')}>
            {t('feedback.exportHtml')}
          </button>
        </div>
      )}
      {comparable && comparing && (
        <CompareView list={list} initial={current.id} onClose={() => setComparing(false)} />
      )}
      {current && !(comparable && comparing) && (
        <ReviewView
          key={(shown ?? current).id}
          editor={editor}
          reviews={reviews}
          record={shown ?? current}
          problemId={problemId}
          onLocal={onLocal}
        />
      )}
      <ChatPacket reviews={reviews} />
    </>
  );
}
