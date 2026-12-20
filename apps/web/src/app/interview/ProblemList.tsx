/** The built-in problems, to search and filter, for the New board dialog and the home screen. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DIFFICULTIES,
  filterProblems,
  firstSentence,
  type Difficulty,
  type Problem,
} from '../../interview/problems';
import styles from './interview.module.css';

export function ProblemList({
  problems,
  query,
  chosen,
  done,
  onPick,
}: Readonly<{
  problems: readonly Problem[];
  /** What has been typed elsewhere. Without it, the list has a search box of its own. */
  query?: string;
  chosen?: string;
  /** The problems submitted at least once. */
  done: ReadonlySet<string>;
  onPick: (problem: Problem) => void;
}>) {
  const { t } = useTranslation();
  const [difficulty, setDifficulty] = useState<Difficulty | ''>('');
  const [tag, setTag] = useState('');
  const [search, setSearch] = useState('');
  const tags = [...new Set(problems.flatMap((problem) => problem.tags))].sort((a, b) => a.localeCompare(b));
  const shown = filterProblems(problems, { query: query ?? search, difficulty, tag });

  return (
    <>
      <div className={styles.filters}>
        {query === undefined && (
          <label>
            {t('problems.search')}
            <input
              type="search"
              className={styles.input}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        )}
        <label>
          {t('problems.difficulty')}
          <select
            className={styles.input}
            value={difficulty}
            onChange={(event) => setDifficulty(event.target.value as Difficulty | '')}
          >
            <option value="">{t('problems.any')}</option>
            {DIFFICULTIES.map((one) => (
              <option key={one} value={one}>
                {t(`problems.level.${one}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('problems.tag')}
          <select className={styles.input} value={tag} onChange={(event) => setTag(event.target.value)}>
            <option value="">{t('problems.any')}</option>
            {tags.map((one) => (
              <option key={one}>{one}</option>
            ))}
          </select>
        </label>
      </div>
      {shown.length === 0 && <p className={styles.note}>{t('problems.none')}</p>}
      <ul className={styles.problems} aria-label={t('problems.list')}>
        {shown.map((problem) => (
          <li key={problem.id}>
            <button
              type="button"
              aria-current={problem.id === chosen ? 'true' : undefined}
              onClick={() => onPick(problem)}
            >
              <strong>
                <span
                  className={styles.status}
                  data-done={done.has(problem.id) || undefined}
                  aria-hidden="true"
                />
                {problem.title}
              </strong>
              <span>{firstSentence(problem.brief.whatItIs)}</span>
              <span className={styles.note}>
                {[t(`problems.level.${problem.difficulty}`), ...problem.tags].join(' · ')}
              </span>
              <span className={styles.hidden}>
                {t(done.has(problem.id) ? 'problems.submitted' : 'problems.notSubmitted')}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
