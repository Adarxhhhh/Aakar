/** The problem and the notes, beside the board. Along the foot of a narrow screen. */
import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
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

export function InterviewPanel({
  editor,
  session,
  state,
  panel,
  feedback,
  unseen,
}: Readonly<{
  editor: Editor;
  session: Session;
  state: SessionState;
  panel: Panel;
  /** What the Feedback tab shows. */
  feedback: ReactNode;
  /** Whether there is feedback not looked at yet. */
  unseen: boolean;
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

  const onTabKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const by = event.key === 'ArrowRight' ? 1 : TABS.length - 1;
    const next = TABS[(TABS.indexOf(panel.tab) + by) % TABS.length]!;
    panel.show(next);
    tabs.current?.querySelector<HTMLElement>(`#panel-tab-${next}`)?.focus();
  };

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.buttons !== 1) return;
    const right = event.currentTarget.parentElement!.getBoundingClientRect().right;
    panel.resize(right - event.clientX);
  };

  return (
    <aside
      className={styles.panel}
      aria-label={t('interview.panel')}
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
          {TABS.map((tab) => (
            <button
              key={tab}
              id={`panel-tab-${tab}`}
              type="button"
              role="tab"
              className={styles.tab}
              aria-selected={panel.tab === tab}
              aria-controls="panel-body"
              tabIndex={panel.tab === tab ? 0 : -1}
              onClick={() => panel.show(tab)}
              onKeyDown={onTabKey}
            >
              {t(`interview.tab.${tab}`)}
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
        aria-labelledby={`panel-tab-${panel.tab}`}
        tabIndex={0}
      >
        {panel.tab === 'feedback' && feedback}
        {panel.tab === 'problem' && (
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
        {panel.tab === 'notes' && (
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
