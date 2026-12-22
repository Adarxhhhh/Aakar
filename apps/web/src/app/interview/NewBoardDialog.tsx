/** Starting a session (section 6.1). Enter starts with what is there; nothing is required. */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_FRAMEWORK, FRAMEWORKS, LEVELS, type Level } from '../../interview/frameworks';
import { PROBLEMS } from '../../interview/library';
import { describeProduct } from '../../localai/brief';
import {
  emptyBrief,
  filterProblems,
  matchProblem,
  type Problem,
  type ProblemBrief,
} from '../../interview/problems';
import type { BoardSetup } from '../../storage/session';
import app from '../App.module.css';
import { isReady, useLocalModel } from '../localmodel/useLocalModel';
import { BriefFields, BriefText, isBlank } from './Brief';
import styles from './interview.module.css';
import { Button } from '../ui/Button';
import { ProblemList } from './ProblemList';
import { loadLevel } from '../settings/prefs';

const TIMES = ['35', '45', '60', ''] as const;

export function NewBoardDialog({
  problem: asked,
  done,
  onStart,
  onClose,
}: Readonly<{
  /** A problem already chosen, from the home screen or the command palette. */
  problem?: Problem;
  /** The problems submitted at least once. */
  done: ReadonlySet<string>;
  onStart: (setup: BoardSetup) => void;
  onClose: () => void;
}>) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState(asked?.title ?? '');
  const [own, setOwn] = useState(false);
  const [statement, setStatement] = useState('');
  const [edited, setEdited] = useState<ProblemBrief | null>(null);
  const [rewriting, setRewriting] = useState(false);
  const [level, setLevel] = useState<Level>(loadLevel);
  const [frameworkId, setFrameworkId] = useState(DEFAULT_FRAMEWORK);
  const [time, setTime] = useState<(typeof TIMES)[number]>('45');
  const [mode, setMode] = useState<BoardSetup['mode']>('practice');
  const { state: model, manager } = useLocalModel();
  /** A draft being asked for from the local model, and whether the last one could not be had. */
  const [drafting, setDrafting] = useState<'idle' | 'working' | 'failed'>('idle');
  const drafts = useRef<AbortController | null>(null);

  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
    // The dialog would otherwise start on its scrolling body, and a person using the keyboard must type nowhere.
    first.current?.focus();
  }, []);
  useEffect(() => () => drafts.current?.abort(), []);

  const match = matchProblem(typed, PROBLEMS);
  const found = !own && match.kind === 'exact' ? match.problem : null;
  const named = typed.trim().length > 0;
  // Part of a name narrows the list; a name nothing has leaves all of it to choose from.
  const narrowed = filterProblems(PROBLEMS, { query: typed }).length > 0;
  const brief = edited ?? found?.brief ?? emptyBrief();

  const name = (text: string) => {
    // A card rewritten for one problem says nothing about another.
    // A draft written for one name says nothing about another.
    if (matchProblem(text, PROBLEMS).kind === 'exact' || found || edited?.source === 'drafted_by_model') {
      setEdited(null);
    }
    setDrafting('idle');
    setTyped(text);
  };
  const pick = (problem: Problem) => {
    setOwn(false);
    setEdited(null);
    setRewriting(false);
    setTyped(problem.title);
  };

  /** Asks the local model for a draft of the card. Only the typed name and the level are sent. */
  async function describe() {
    drafts.current?.abort();
    const abort = new AbortController();
    drafts.current = abort;
    setDrafting('working');
    try {
      const card = await describeProduct(typed.trim(), level, await manager.model(), abort.signal);
      if (abort.signal.aborted) return;
      if (card) setEdited(card);
      setDrafting(card ? 'idle' : 'failed');
    } catch {
      if (!abort.signal.aborted) setDrafting('failed');
    }
  }

  const start = () => {
    const card = isBlank(brief) ? {} : { brief: { ...brief } };
    onStart({
      problem: found
        ? { id: found.id, title: found.title, summary: found.summary, ...card }
        : { title: typed.trim(), summary: statement, ...card },
      level,
      frameworkId,
      mode,
      durationMin: time ? Number(time) : null,
    });
  };

  return (
    <dialog
      ref={dialog}
      className={`${app.dialog} ${styles.newBoard}`}
      aria-labelledby="new-board-title"
      onClose={onClose}
      // Keys pressed here are not meant for the board behind.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          start();
        }}
      >
        <div className={styles.dialogHead}>
          <h2 id="new-board-title">{t('newBoard.title')}</h2>
        </div>
        <div className={styles.dialogBody}>
          <label className={styles.text}>
            <span>{t('newBoard.problem')}</span>
            <input
              ref={first}
              className={styles.input}
              maxLength={200}
              placeholder={t('newBoard.problemExample')}
              value={typed}
              onChange={(event) => name(event.target.value)}
            />
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={own} onChange={(event) => setOwn(event.target.checked)} />
            {t('newBoard.own')}
          </label>
          <div className={styles.choices}>
            <label>
              {t('newBoard.level')}
              <select
                className={styles.input}
                value={level}
                onChange={(event) => setLevel(event.target.value as Level)}
              >
                {LEVELS.map((one) => (
                  <option key={one} value={one}>
                    {t(`level.${one}`)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('newBoard.framework')}
              <select
                className={styles.input}
                value={frameworkId}
                onChange={(event) => setFrameworkId(event.target.value)}
              >
                {FRAMEWORKS.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('newBoard.time')}
              <select
                className={styles.input}
                value={time}
                onChange={(event) => setTime(event.target.value as (typeof TIMES)[number])}
              >
                {TIMES.map((one) => (
                  <option key={one} value={one}>
                    {one ? t('newBoard.minutes', { count: Number(one) }) : t('newBoard.untimed')}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('newBoard.mode')}
              <select
                className={styles.input}
                value={mode}
                onChange={(event) => setMode(event.target.value as BoardSetup['mode'])}
              >
                <option value="practice">{t('mode.practice')}</option>
                <option value="mock">{t('mode.mock')}</option>
              </select>
            </label>
          </div>
          {!own && match.kind === 'close' && named && (
            <p>
              <button type="button" className={styles.action} onClick={() => pick(match.problem)}>
                {t('newBoard.didYouMean', { name: match.problem.title })}
              </button>
            </p>
          )}
          {!own && !found && (
            <>
              {match.kind === 'none' && named && !narrowed && (
                <p className={styles.suggestions}>
                  {t('newBoard.closest')}
                  {match.suggestions.map((problem) => (
                    <button
                      key={problem.id}
                      type="button"
                      className={styles.action}
                      onClick={() => pick(problem)}
                    >
                      {problem.title}
                    </button>
                  ))}
                </p>
              )}
              {/* With a name of one's own, the card comes next, not the whole list. */}
              {(!named || narrowed) && (
                <ProblemList problems={PROBLEMS} query={typed} done={done} onPick={pick} />
              )}
            </>
          )}
          {(own || named) && (
            <section className={styles.card} aria-label={t('brief.title')}>
              <h3>{found ? t('brief.titleOf', { name: found.title }) : t('brief.title')}</h3>
              {!found && (
                <label className={styles.text}>
                  <span>{t('interview.statement')}</span>
                  <textarea
                    className={styles.input}
                    rows={3}
                    maxLength={10_000}
                    placeholder={t('interview.statementExample')}
                    value={statement}
                    onChange={(event) => setStatement(event.target.value)}
                  />
                </label>
              )}
              {!found && named && isReady(model) && (
                <p>
                  <button
                    type="button"
                    className={styles.action}
                    disabled={drafting === 'working'}
                    onClick={() => void describe()}
                  >
                    {drafting === 'working'
                      ? t(model.phase === 'waking' ? 'brief.waking' : 'brief.describing')
                      : t('brief.describe')}
                  </button>{' '}
                  <span className={styles.note}>{t('brief.describeAbout')}</span>
                </p>
              )}
              {drafting === 'failed' && <p className={styles.note}>{t('brief.draftFailed')}</p>}
              {brief.source === 'drafted_by_model' && (
                <p className={styles.note}>{t('brief.draftedBy', { model: brief.modelLabel ?? '' })}</p>
              )}
              {rewriting || !found ? (
                <BriefFields brief={brief} onChange={setEdited} />
              ) : (
                <>
                  <BriefText brief={brief} />
                  <button type="button" className={styles.action} onClick={() => setRewriting(true)}>
                    {t('brief.edit')}
                  </button>
                </>
              )}
            </section>
          )}
        </div>
        <div className={styles.buttons}>
          <Button onClick={onClose}>{t('newBoard.cancel')}</Button>
          <Button type="submit" variant="primary">
            {t('newBoard.start')}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
