/** The problem and the notes, beside the board. Along the foot of a narrow screen. */
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import { frameworkOf, stepOf } from '../../interview/frameworks';
import { PROBLEMS } from '../../interview/library';
import type { Session, SessionState } from '../../storage/session';
import { BriefCard, briefOf, BriefText, isBlank } from './Brief';
import styles from './interview.module.css';
import { StepForm } from './StepForm';
import { StepGuide } from './StepGuide';
import { PANEL_WIDTH, type Panel, type Tab } from './useInterview';

const TABS: readonly Tab[] = ['problem', 'notes', 'feedback'];
/** What the panel shows while something is selected (or a tool is about to draw): the style of it. */
type View = Tab | 'style';

export function InterviewPanel({
  editor,
  session,
  state,
  panel,
  feedback,
  unseen,
  style,
}: Readonly<{
  editor: Editor;
  session: Session;
  state: SessionState;
  panel: Panel;
  /** What the Feedback tab shows. */
  feedback: ReactNode;
  /** Whether there is feedback not looked at yet. */
  unseen: boolean;
  /** The style of what is selected, or null with nothing to style: then it is the guide and the notes. */
  style: ReactNode;
}>) {
  const { t } = useTranslation();
  const tabs = useRef<HTMLDivElement>(null);
  const { meta, notes } = state;
  const readOnly = state.status !== 'ready';
  const framework = frameworkOf(meta.frameworkId);
  const step = stepOf(framework, meta.activeStepId);
  const problem = PROBLEMS.find((one) => one.id === meta.problem.id);
  const brief = briefOf(meta.problem.brief);
  const updateMeta = (change: Parameters<Session['updateMeta']>[0]) => void session.updateMeta(change);
  const done = meta.doneSteps?.includes(step.id) ?? false;

  // The panel follows what is going on: with something to style it opens on Style, and with nothing it is back to
  // the guide. It stays where it is while it is being used (a button in it may well select what it has just made),
  // and a tab asked for by name (the feedback arriving, or a click) is looked at until the context changes.
  const styling = style !== null;
  const views: readonly View[] = styling ? ['style', ...TABS] : TABS;
  const [away, setAway] = useState({ styling, asked: panel.asked, used: false });
  if (away.styling !== styling) setAway((now) => ({ styling, asked: panel.asked, used: now.used }));
  const elsewhere = away.used || away.asked !== panel.asked;
  const view: View = styling && !elsewhere ? 'style' : panel.tab;
  const pick = (next: View) => {
    if (next === 'style') setAway({ styling, asked: panel.asked, used: false });
    else panel.show(next);
  };
  // A press anywhere but in the panel, on the board, hands it back to what is selected.
  const aside = useRef<HTMLElement>(null);
  useEffect(() => {
    const outside = (event: Event) => {
      if (event.target instanceof Node && !aside.current?.contains(event.target)) {
        setAway((now) => (now.used ? { ...now, used: false, asked: panel.asked } : now));
      }
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [panel.asked]);

  const onTabKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const by = event.key === 'ArrowRight' ? 1 : views.length - 1;
    const next = views[(views.indexOf(view) + by) % views.length]!;
    pick(next);
    tabs.current?.querySelector<HTMLElement>(`#panel-tab-${next}`)?.focus();
  };

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.buttons !== 1) return;
    const right = event.currentTarget.parentElement!.getBoundingClientRect().right;
    panel.resize(right - event.clientX);
  };

  return (
    <aside
      ref={aside}
      className={styles.panel}
      aria-label={t('interview.panel')}
      // A press on Style does not count: it is already what the selection asks for, and counting it would
      // swap in the tab asked for last, taking the pressed button away before the click reaches it.
      onPointerDownCapture={() => {
        if (view !== 'style') setAway((now) => (now.used ? now : { ...now, used: true }));
      }}
      style={{ '--panel-width': `${panel.width}px` } as CSSProperties}
    >
      <div // NOSONAR: a splitter takes focus and arrow keys, as ARIA describes it; an <hr> takes neither
        className={styles.grip}
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={t('interview.resize')}
        aria-valuemin={PANEL_WIDTH.least}
        aria-valuemax={PANEL_WIDTH.most}
        aria-valuenow={panel.width}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={drag}
        onKeyDown={(event) => {
          const by = { ArrowLeft: 16, ArrowRight: -16 }[event.key];
          if (!by) return;
          event.preventDefault();
          event.stopPropagation();
          panel.resize(panel.width + by);
        }}
      />
      <div className={styles.tabs}>
        <div ref={tabs} role="tablist" aria-label={t('interview.panel')}>
          {views.map((tab) => (
            <button
              key={tab}
              id={`panel-tab-${tab}`}
              type="button"
              role="tab"
              className={styles.tab}
              aria-selected={view === tab}
              aria-controls="panel-body"
              tabIndex={view === tab ? 0 : -1}
              onClick={() => pick(tab)}
              onKeyDown={onTabKey}
            >
              {t(tab === 'style' ? 'style.label' : `interview.tab.${tab}`)}
              {tab === 'feedback' && unseen && (
                <>
                  <span className={styles.dot} aria-hidden="true" />
                  <span className={styles.hidden}>{t('feedback.tabNew')}</span>
                </>
              )}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={styles.remove}
          aria-label={t('interview.close')}
          onClick={panel.close}
        >
          ×
        </button>
      </div>
      <div
        id="panel-body"
        className={styles.body}
        role="tabpanel"
        aria-labelledby={`panel-tab-${view}`}
        tabIndex={0}
      >
        {view === 'style' && style}
        {view === 'feedback' && feedback}
        {view === 'problem' && (
          <>
            <h2>{meta.problem.title || t('interview.noProblem')}</h2>
            <p className={styles.note}>
              {t('interview.setup', {
                level: t(`level.${meta.level}`),
                framework: framework.name,
                mode: t(`mode.${meta.mode}`),
              })}
            </p>
            <label className={styles.text}>
              <span>{t('interview.statement')}</span>
              <textarea
                className={styles.input}
                rows={3}
                maxLength={10_000}
                readOnly={readOnly}
                placeholder={t('interview.statementExample')}
                value={meta.problem.summary}
                onChange={(event) =>
                  updateMeta((now) => ({ ...now, problem: { ...now.problem, summary: event.target.value } }))
                }
              />
            </label>
            <BriefCard
              brief={brief}
              readOnly={readOnly}
              onChange={(next) =>
                updateMeta((now) => ({ ...now, problem: { ...now.problem, brief: { ...next } } }))
              }
            />
          </>
        )}
        {view === 'notes' && (
          <fieldset className={styles.plain} disabled={readOnly}>
            <h2>{step.title}</h2>
            <p>{step.goal}</p>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={done}
                onChange={(event) => {
                  const { checked } = event.target;
                  updateMeta((now) => {
                    const others = (now.doneSteps ?? []).filter((id) => id !== step.id);
                    return { ...now, doneSteps: checked ? [...others, step.id] : others };
                  });
                }}
              />
              {t('interview.done')}
            </label>
            {brief && !isBlank(brief) && (
              <details className={styles.card}>
                <summary>{t('brief.title')}</summary>
                <BriefText brief={brief} />
              </details>
            )}
            {meta.mode === 'practice' && (
              <StepGuide key={step.id} meta={meta} step={step} problem={problem} update={updateMeta} />
            )}
            <StepForm
              key={`${state.boardId}:${step.id}`}
              editor={editor}
              frameworkId={framework.id}
              step={step}
              notes={notes}
              update={(change) => void session.updateNotes(change)}
            />
          </fieldset>
        )}
      </div>
    </aside>
  );
}
