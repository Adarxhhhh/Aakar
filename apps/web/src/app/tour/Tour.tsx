/**
 * The first-run tour (section 13.9): an offer, then five short stops over a sample board. It is a card at the foot of
 * the screen, not a blocking window, so the board can be used while it is read, and every part of it can be skipped.
 */
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import styles from './tour.module.css';
import { TOUR_STOPS, type TourShow } from './tourState';

interface Props {
  /** `offer` before it starts, then the number of the stop. */
  at: 'offer' | number;
  onStart: () => void;
  onSkip: () => void;
  onGo: (stop: number) => void;
  onShow: (what: TourShow) => void;
  onFinish: () => void;
}

export function Tour({ at, onStart, onSkip, onGo, onShow, onFinish }: Readonly<Props>) {
  const { t } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  // A new stop is announced by moving to its heading, which keeps the keyboard where the card is.
  useEffect(() => {
    if (at !== 'offer') heading.current?.focus();
  }, [at]);

  if (at === 'offer') {
    return (
      <section // NOSONAR: Escape skips the tour from anywhere in it; what is operated are the buttons inside
        className={styles.tour}
        aria-labelledby="tour-title"
        onKeyDown={(event) => event.key === 'Escape' && onSkip()}
      >
        <h2 id="tour-title" ref={heading} tabIndex={-1}>
          {t('tour.welcome')}
        </h2>
        <p>{t('tour.offer')}</p>
        <div className={styles.row}>
          <Button variant="primary" onClick={onStart}>
            {t('tour.start')}
          </Button>
          <Button onClick={onSkip}>{t('tour.skip')}</Button>
        </div>
      </section>
    );
  }

  const stop = TOUR_STOPS[at];
  if (!stop) return null;
  const last = at === TOUR_STOPS.length - 1;
  return (
    <section // NOSONAR: Escape skips the tour from anywhere in it; what is operated are the buttons inside
      className={styles.tour}
      aria-labelledby="tour-title"
      onKeyDown={(event) => event.key === 'Escape' && onSkip()}
    >
      <p className={styles.count}>{t('tour.count', { n: at + 1, total: TOUR_STOPS.length })}</p>
      <h2 id="tour-title" ref={heading} tabIndex={-1}>
        {t(`tour.${stop.id}.title`)}
      </h2>
      <p>{t(`tour.${stop.id}.text`)}</p>
      <div className={styles.row}>
        {stop.show && <Button onClick={() => onShow(stop.show)}>{t(`tour.${stop.id}.show`)}</Button>}
        {at > 0 && <Button onClick={() => onGo(at - 1)}>{t('tour.back')}</Button>}
        <Button variant="primary" onClick={() => (last ? onFinish() : onGo(at + 1))}>
          {t(last ? 'tour.finish' : 'tour.next')}
        </Button>
        {!last && (
          <Button variant="ghost" onClick={onSkip}>
            {t('tour.skip')}
          </Button>
        )}
      </div>
    </section>
  );
}
