/** Help for practising (section 6.7). Nothing here is shown in a mock interview. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BoardMeta } from '../../files/board';
import type { Step } from '../../interview/frameworks';
import type { Problem } from '../../interview/problems';
import styles from './interview.module.css';

type Change = (change: (meta: BoardMeta) => BoardMeta) => void;

export function StepGuide({
  meta,
  step,
  problem,
  update,
}: Readonly<{ meta: BoardMeta; step: Step; problem: Problem | undefined; update: Change }>) {
  const { t } = useTranslation();
  const [reference, setReference] = useState(false);
  const hints = problem?.clarifyingHints ?? [];
  const shown = Math.min(meta.hintsShown ?? 0, hints.length);
  const ticked = meta.selfCheck?.[step.id] ?? [];
  const notes = problem?.referenceNotes;

  const tick = (id: string, on: boolean) =>
    update((now) => {
      const before = now.selfCheck?.[step.id] ?? [];
      const after = on ? [...before.filter((one) => one !== id), id] : before.filter((one) => one !== id);
      return { ...now, selfCheck: { ...now.selfCheck, [step.id]: after } };
    });

  return (
    <>
      <details className={styles.card}>
        <summary>{t('guide.good')}</summary>
        <ul>
          {step.goodLooksLike.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p>
          <strong>{t(`level.${meta.level}`)}: </strong>
          {step.levelExpectations[meta.level]}
        </p>
      </details>
      <details className={styles.card}>
        <summary>{t('guide.check')}</summary>
        {step.criteria.map((criterion) => (
          <label key={criterion.id} className={styles.check}>
            <input
              type="checkbox"
              checked={ticked.includes(criterion.id)}
              onChange={(event) => tick(criterion.id, event.target.checked)}
            />
            {criterion.label}
          </label>
        ))}
      </details>
      {hints.length > 0 && (
        <div className={styles.card}>
          <ol aria-live="polite">
            {hints.slice(0, shown).map((hint) => (
              <li key={hint}>{hint}</li>
            ))}
          </ol>
          <button
            type="button"
            className={styles.action}
            disabled={shown === hints.length}
            onClick={() => update((now) => ({ ...now, hintsShown: shown + 1 }))}
          >
            {t('guide.hint', { shown, count: hints.length })}
          </button>
        </div>
      )}
      {notes && (
        <div className={styles.card}>
          {reference ? (
            (['scaleHints', 'keyChallenges', 'commonDeepDives'] as const).map((part) => (
              <section key={part}>
                <h4>{t(`guide.${part}`)}</h4>
                <ul>
                  {notes[part].map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </section>
            ))
          ) : (
            <button type="button" className={styles.action} onClick={() => setReference(true)}>
              {t('guide.reveal')}
            </button>
          )}
        </div>
      )}
    </>
  );
}
