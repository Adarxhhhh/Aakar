/** The steps of the interview and its clock, under the top bar (sections 6.3 and 6.4). */
import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import { frameworkOf, stepOf, type Step } from '../../interview/frameworks';
import { budget, clock, isRunning, isUsed, NUDGE_AT, spent, stateOf, total } from '../../interview/timer';
import { STEP_TOKENS } from '../../render/stepColours';
import type { Session, SessionState } from '../../storage/session';
import { Button, IconButton } from '../ui/Button';
import { Icon } from '../ui/icons';
import styles from './interview.module.css';
import { useNow, type Panel } from './useInterview';

const NUDGES = 'aakar.nudges';
/** How long the times can be put back after Reset timer. */
const UNDO_MS = 8000;
// Only for the plain list on a narrow screen, where an option cannot hold a picture.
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
  // Clearing the times is done at once, and can be taken back for a few seconds.
  const [lastReset, setLastReset] = useState<{ undo: () => Promise<void>; boardId: string | null } | null>(
    null,
  );
  const readOnly = state.status !== 'ready';
  const used = isUsed(meta.timer);
  useEffect(() => {
    if (!lastReset) return;
    const timeout = setTimeout(() => setLastReset(null), UNDO_MS);
    return () => clearTimeout(timeout);
  }, [lastReset]);
  // Another board has other times, and a clock that has run again has moved on.
  const cleared = lastReset && lastReset.boardId === boardId && !used ? lastReset.undo : null;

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
      <button
        type="button"
        className={styles.problem}
        data-empty={meta.problem.title ? undefined : true}
        onClick={() => panel.show('problem')}
      >
        <span className={styles.problemName}>{meta.problem.title || t('interview.noProblem')}</span>
        <Icon name="chevron" size={16} />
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
                  style={{ '--step': `var(${STEP_TOKENS[index] ?? '--accent'})` } as CSSProperties}
                  aria-current={step.id === active.id ? 'step' : undefined}
                  title={t('interview.stepTitle', { name: step.title, number: index + 1 })}
                  onClick={(event) => {
                    if (event.altKey) editor.selectStep(step.id);
                    else choose(step.id);
                  }}
                >
                  <span className={styles.badge} data-status={statusOf(step)} aria-hidden="true">
                    {statusOf(step) === 'done' ? <Icon name="check" size={12} /> : index + 1}
                  </span>
                  <span className={styles.chipLabel}>{step.short}</span>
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
        <span className={styles.timer} data-running={running || undefined}>
          <Icon name="timer" size={16} />
          <span role="timer" aria-label={t(left === null ? 'interview.elapsed' : 'interview.left')}>
            {clock(left ?? elapsed)}
          </span>
        </span>
        {meta.mode === 'mock' && left !== null && left <= 0 && <strong>{t('interview.timeUp')}</strong>}
        <Button
          size="sm"
          icon={running ? 'pause' : 'play'}
          collapse="narrow"
          disabled={readOnly}
          onClick={() => void (running ? session.pauseTimer() : session.startTimer())}
        >
          {t(running ? 'interview.pause' : 'interview.start')}
        </Button>
        <IconButton
          size="sm"
          icon="reset"
          label={t('interview.reset')}
          disabled={readOnly || !used}
          onClick={() => void session.resetTimer().then((undo) => setLastReset(undo && { undo, boardId }))}
        />
      </div>
      <Button
        size="sm"
        icon="colours"
        collapse="wide"
        aria-pressed={stepColours}
        onClick={() => editor.toggleStepColours()}
      >
        {t('interview.colours')}
      </Button>
      <Button size="sm" icon="notes" collapse="wide" aria-pressed={panel.open} onClick={panel.toggle}>
        {t('interview.panel')}
      </Button>
      <p className={styles.prompt}>
        <span className={styles.where}>
          {t('interview.where', {
            number: framework.steps.indexOf(active) + 1,
            total: framework.steps.length,
            name: active.title,
          })}
        </span>
        <span className={styles.goal}>{active.goal}</span>
        <span className={styles.finished}>
          {t('interview.finished', {
            done: framework.steps.filter((step) => statusOf(step) === 'done').length,
            total: framework.steps.length,
          })}
        </span>
      </p>
      {cleared && (
        <output className={styles.nudge}>
          <span>{t('interview.cleared')}</span>
          <Button
            size="sm"
            onClick={() => {
              setLastReset(null);
              void cleared();
            }}
          >
            {t('interview.undoReset')}
          </Button>
        </output>
      )}
      {nudge && (
        <output className={styles.nudge}>
          <span>{t('interview.nudge', { name: active.title })}</span>
          <Button size="sm" onClick={() => setDismissed([...dismissed, nudged])}>
            {t('interview.dismiss')}
          </Button>
          <Button size="sm" onClick={silence}>
            {t('interview.noNudges')}
          </Button>
        </output>
      )}
    </div>
  );
}
