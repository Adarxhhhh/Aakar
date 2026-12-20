/** The steps of the interview and its clock, under the top bar (sections 6.3 and 6.4). */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import { frameworkOf, stepOf, type Step } from '../../interview/frameworks';
import { budget, clock, isRunning, NUDGE_AT, spent, stateOf, total } from '../../interview/timer';
import type { Session, SessionState } from '../../storage/session';
import styles from './interview.module.css';
import { useNow, type Panel } from './useInterview';

const NUDGES = 'aakar.nudges';
const MARKS = { notStarted: '○', inProgress: '◐', done: '✓' } as const;

const nudgesWanted = () => {
  try {
    return localStorage.getItem(NUDGES) !== 'off';
  } catch {
    return true;
  }
};

export function StepBar({
  editor,
  session,
  state,
  panel,
  stepColours,
}: Readonly<{
  editor: Editor;
  session: Session;
  state: SessionState;
  panel: Panel;
  stepColours: boolean;
}>) {
  const { t } = useTranslation();
  const { meta, boardId } = state;
  const framework = frameworkOf(meta.frameworkId);
  const active = stepOf(framework, meta.activeStepId);
  const running = isRunning(meta.timer);
  const now = useNow(running);
  const [nudges, setNudges] = useState(nudgesWanted);
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  const readOnly = state.status !== 'ready';

  const duration = meta.timer.durationMin ? meta.timer.durationMin * 60 : null;
  const elapsed = total(meta.timer, now);
  const left = duration === null ? null : duration - elapsed;
  const allowed = budget(meta.timer, active);
  const nudged = `${boardId}:${active.id}`;
  const nudge =
    nudges &&
    running &&
    allowed !== null &&
    spent(meta.timer, active.id, active.id, now) >= allowed * NUDGE_AT &&
    !dismissed.includes(nudged);

  const statusOf = (step: Step) => stateOf(meta, step.id, now);
  const timeOf = (step: Step) => {
    const used = clock(spent(meta.timer, step.id, meta.activeStepId, now));
    const of = budget(meta.timer, step);
    return of === null ? used : `${used} / ${clock(of)}`;
  };
  const choose = (stepId: string) => void session.setStep(stepId);
  const silence = () => {
    setNudges(false);
    try {
      localStorage.setItem(NUDGES, 'off');
    } catch {
      // Silent for now, at least.
    }
  };

  return (
    <div className={styles.stepBar}>
      <button type="button" className={styles.problem} onClick={() => panel.show('problem')}>
        {meta.problem.title || t('interview.noProblem')}
      </button>
      <nav className={styles.steps} aria-label={t('interview.steps')}>
        <ol>
          {framework.steps.map((step, index) => {
            const used = spent(meta.timer, step.id, meta.activeStepId, now);
            const of = budget(meta.timer, step);
            return (
              <li key={step.id}>
                <button
                  type="button"
                  className={styles.chip}
                  aria-current={step.id === active.id ? 'step' : undefined}
                  title={t('interview.stepTitle', { name: step.title, number: index + 1 })}
                  onClick={(event) => {
                    if (event.altKey) editor.selectStep(step.id);
                    else choose(step.id);
                  }}
                >
                  <span aria-hidden="true">{MARKS[statusOf(step)]}</span>
                  <span>{step.short}</span>
                  <span className={styles.hidden}>{t(`interview.state.${statusOf(step)}`)}</span>
                  <span className={styles.time}>{timeOf(step)}</span>
                  {of !== null && (
                    <span className={styles.progress} aria-hidden="true">
                      <span
                        style={{ width: `${Math.min(100, (used / of) * 100)}%` }}
                        data-over={used > of || undefined}
                      />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <select
        className={styles.stepSelect}
        aria-label={t('interview.step')}
        value={active.id}
        onChange={(event) => choose(event.target.value)}
      >
        {framework.steps.map((step) => (
          <option key={step.id} value={step.id}>
            {`${MARKS[statusOf(step)]} ${step.title} ${timeOf(step)}`}
          </option>
        ))}
      </select>
      <div className={styles.clock}>
        <span role="timer" aria-label={t(left === null ? 'interview.elapsed' : 'interview.left')}>
          {clock(left ?? elapsed)}
        </span>
        {meta.mode === 'mock' && left !== null && left <= 0 && <strong>{t('interview.timeUp')}</strong>}
        <button
          type="button"
          className={styles.action}
          disabled={readOnly}
          onClick={() => void (running ? session.pauseTimer() : session.startTimer())}
        >
          {t(running ? 'interview.pause' : 'interview.start')}
        </button>
      </div>
      <button
        type="button"
        className={styles.action}
        aria-pressed={stepColours}
        onClick={() => editor.toggleStepColours()}
      >
        {t('interview.colours')}
      </button>
      <button type="button" className={styles.action} aria-pressed={panel.open} onClick={panel.toggle}>
        {t('interview.panel')}
      </button>
      {nudge && (
        <div className={styles.nudge} role="status">
          <span>{t('interview.nudge', { name: active.title })}</span>
          <button
            type="button"
            className={styles.action}
            onClick={() => setDismissed([...dismissed, nudged])}
          >
            {t('interview.dismiss')}
          </button>
          <button type="button" className={styles.action} onClick={silence}>
            {t('interview.noNudges')}
          </button>
        </div>
      )}
    </div>
  );
}
