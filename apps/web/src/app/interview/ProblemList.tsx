/** The built-in problems, by topic, to search and filter, for the New board dialog and the home screen. */
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DIFFICULTIES,
  filterProblems,
  firstSentence,
  type Difficulty,
  type Problem,
} from '../../interview/problems';
import { byTopic, TOPICS, type Topic } from '../../interview/topics';
import styles from './problemList.module.css';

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
  const uid = useId();
  const [difficulty, setDifficulty] = useState<Difficulty | ''>('');
  const [topic, setTopic] = useState<Topic | ''>('');
  const [search, setSearch] = useState('');
  const matching = filterProblems(problems, { query: query ?? search, difficulty });
  const shelves = byTopic(matching);
  const shown = topic ? shelves.filter((shelf) => shelf.topic === topic) : shelves;
  const countIn = (one: Topic) => shelves.find((shelf) => shelf.topic === one)?.problems.length ?? 0;

  return (
    <div className={styles.root}>
      <div className={styles.filters}>
        {query === undefined && (
          <label className={styles.search}>
            <span>{t('problems.search')}</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
        )}
        <div // NOSONAR: a row of toggle buttons is a group, as ARIA describes it; a <fieldset> would bring a border and a legend
          role="group"
          aria-label={t('problems.difficulty')}
          className={styles.chips}
        >
          <Chip pressed={difficulty === ''} onClick={() => setDifficulty('')}>
            {t('problems.any')}
          </Chip>
          {DIFFICULTIES.map((one) => (
            <Chip key={one} pressed={difficulty === one} onClick={() => setDifficulty(one)}>
              {t(`problems.level.${one}`)}
            </Chip>
          ))}
        </div>
        <div // NOSONAR: a row of toggle buttons is a group, as ARIA describes it; a <fieldset> would bring a border and a legend
          role="group"
          aria-label={t('problems.topics')}
          className={styles.chips}
        >
          <Chip pressed={topic === ''} onClick={() => setTopic('')}>
            {t('problems.allTopics')}
          </Chip>
          {TOPICS.filter((one) => countIn(one) > 0 || topic === one).map((one) => (
            <Chip key={one} pressed={topic === one} onClick={() => setTopic(topic === one ? '' : one)}>
              {t(`problems.topic.${one}`)}
              <span className={styles.count}>{countIn(one)}</span>
            </Chip>
          ))}
        </div>
      </div>
      {shown.length === 0 && <p className={styles.none}>{t('problems.none')}</p>}
      <ul className={styles.shelves} aria-label={t('problems.list')}>
        {shown.map(({ topic: one, problems: here }) => (
          <li key={one} className={styles.shelf}>
            <p id={`${uid}-${one}`} className={styles.shelfName}>
              {t(`problems.topic.${one}`)}
              <span className={styles.count}>{here.length}</span>
            </p>
            <ul className={styles.cards} aria-labelledby={`${uid}-${one}`}>
              {here.map((problem) => (
                <li key={problem.id}>
                  <button
                    type="button"
                    className={styles.card}
                    aria-current={problem.id === chosen ? 'true' : undefined}
                    onClick={() => onPick(problem)}
                  >
                    <span className={styles.top}>
                      <span
                        className={styles.status}
                        data-done={done.has(problem.id) || undefined}
                        aria-hidden="true"
                      />
                      <strong>{problem.title}</strong>
                      <span className={styles.level} data-level={problem.difficulty}>
                        {t(`problems.level.${problem.difficulty}`)}
                      </span>
                    </span>
                    <span className={styles.summary}>{firstSentence(problem.brief.whatItIs)}</span>
                    <span className={styles.tags}>{problem.tags.join(' · ')}</span>
                    <span className={styles.hidden}>
                      {t(done.has(problem.id) ? 'problems.submitted' : 'problems.notSubmitted')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Chip({
  pressed,
  onClick,
  children,
}: Readonly<{ pressed: boolean; onClick: () => void; children: ReactNode }>) {
  return (
    <button type="button" className={styles.chip} aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}
