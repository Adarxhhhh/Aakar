/** The user rates their own board, point by point (section 10.6). */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { frameworkOf } from '../../interview/frameworks';
import { stepEvents } from '../../review/events';
import type { Ratings } from '../../review/self';
import app from '../App.module.css';
import interview from '../interview/interview.module.css';
import styles from './feedback.module.css';
import type { SelfReviewing } from './useReviews';

const MARKS = [0, 1, 2, 3, 4] as const;

export function SelfReview({
  rating,
  onSave,
  onClose,
}: Readonly<{ rating: SelfReviewing; onSave: (ratings: Ratings) => void; onClose: () => void }>) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [ratings, setRatings] = useState<Ratings>({});
  const { input } = rating.review;
  const framework = frameworkOf(input.framework.id);
  const seen = stepEvents(rating.seen.events);

  useEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog
      ref={dialog}
      className={`${app.dialog} ${styles.wideDialog}`}
      aria-labelledby="self-review"
      onClose={onClose}
      // Keys pressed here are not meant for the board behind.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave(ratings);
        }}
      >
        <h2 id="self-review">{t('selfReview.title')}</h2>
        <p className={interview.note}>{t('selfReview.how')}</p>
        {input.lints.length > 0 && (
          <details>
            <summary>{t('selfReview.lints', { count: input.lints.length })}</summary>
            <ul>
              {input.lints.map((lint, i) => (
                <li key={`${lint.id} ${i}`}>{lint.message}</li>
              ))}
            </ul>
          </details>
        )}
        {framework.steps
          .filter((step) => input.rubric[step.id])
          .map((step) => (
            <section key={step.id}>
              <h3>{step.title}</h3>
              <details>
                <summary>{t('selfReview.good')}</summary>
                <ul>
                  {step.goodLooksLike.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </details>
              {input.rubric[step.id]!.criteria.map((criterion) => {
                const evidence = seen
                  .find((one) => one.stepId === step.id)
                  ?.criteria.find((one) => one.id === criterion.id)?.evidence;
                return (
                  <fieldset key={criterion.id} className={styles.rating}>
                    <legend>{criterion.label}</legend>
                    <dl className={interview.note}>
                      {(['0', '2', '4'] as const).map((mark) => (
                        <div key={mark}>
                          <dt>{mark}</dt>
                          <dd>{criterion.anchors[mark]}</dd>
                        </div>
                      ))}
                    </dl>
                    {evidence && <p className={interview.note}>{t('selfReview.seen', { evidence })}</p>}
                    <div className={styles.marks}>
                      {MARKS.map((mark) => (
                        <label key={mark}>
                          <input
                            type="radio"
                            name={`${step.id} ${criterion.id}`}
                            checked={ratings[step.id]?.[criterion.id] === mark}
                            onChange={() =>
                              setRatings((now) => ({
                                ...now,
                                [step.id]: { ...now[step.id], [criterion.id]: mark },
                              }))
                            }
                          />
                          {mark}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                );
              })}
            </section>
          ))}
        <div className={`${app.actions} ${styles.foot}`}>
          <button type="submit" className={app.primary} disabled={!Object.keys(ratings).length}>
            {t('selfReview.save')}
          </button>
          <button type="button" className={app.button} onClick={onClose}>
            {t('selfReview.cancel')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
