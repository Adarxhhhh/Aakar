/** What happens when the board is submitted (section 9.2): who gives the feedback, and on what. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { buildPrompt, DEPTHS, promptTokens, TONES } from '../../ai/prompt';
import { LEVELS } from '../../interview/frameworks';
import type { ReviewEvent } from '../../review/events';
import { pictureNames } from '../../review/packet';
import type { ReviewOptions } from '../../review/record';
import { COMPACT_TOKENS, estimateTokens } from '../../serialize/compact';
import { buildReview, type Review } from '../../serialize/reviewInput';
import type { ReviewImage } from '../../serialize/types';
import { logError } from '../../shared/logger';
import app from '../App.module.css';
import interview from '../interview/interview.module.css';
import { copyText } from './clipboard';
import styles from './feedback.module.css';
import { boardPictures } from './pictures';
import { PasteStage, type Copied } from './PasteStage';
import {
  ENGINE_CHOICES,
  loadSettings,
  saveSettings,
  stepsWithContent,
  type PreflightSettings,
} from './preflight';
import type { Preflighting } from './useReviews';
import { LocalModelCard } from '../localmodel/LocalModelCard';
import { isReady, useLocalModel } from '../localmodel/useLocalModel';

/** Past this many tokens a chat may not take it in one message, so it is cut down and offered step by step. */
const TOO_LONG = 25_000;

interface Props {
  flight: Preflighting;
  onCancel: () => void;
  onBuiltin: (review: Review) => void;
  /** The local model's own judgement, with no built-in check. */
  onLocal: (review: Review) => void;
  onSaveManual: (review: Review, events: ReviewEvent[], options: ReviewOptions) => void;
}

export function PreflightDialog({ flight, onCancel, onBuiltin, onLocal, onSaveManual }: Readonly<Props>) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [settings, setSettings] = useState<PreflightSettings>(loadSettings);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => {
    const filled = stepsWithContent(flight.review.input);
    return filled.size ? filled : new Set(flight.review.input.framework.steps.map((step) => step.id));
  });
  const [level, setLevel] = useState(flight.review.input.level);
  /** `null` while choosing; the pictures (maybe none) once the prompt has been copied. */
  const [pasting, setPasting] = useState<{ images: ReviewImage[]; initial: Copied | null } | null>(null);
  const [drawing, setDrawing] = useState(false);
  const { state: model, manager } = useLocalModel();
  const { tone, depth, deep, textOnly } = settings;
  // The local model is offered where one can run, or is already set up; the choice is not lost if it cannot be had now.
  const caps = model.capabilities;
  const localUsable = model.phase !== 'none' || caps === null || caps.webgpu || caps.chrome !== 'unavailable';
  const engine = settings.engine === 'local' && !localUsable ? 'builtin' : settings.engine;
  useEffect(() => void manager.look(), [manager]);
  const change = (next: Partial<PreflightSettings>) =>
    setSettings((now) => {
      const merged = { ...now, ...next };
      saveSettings(merged);
      return merged;
    });

  useEffect(() => dialog.current?.showModal(), []);

  const { board, now, review: first, previous } = flight;
  const stepIds = first.input.framework.steps.map((step) => step.id).filter((id) => chosen.has(id));
  const { review, heavy } = useMemo(() => {
    const whole = buildReview(board, { now, stepIds, level, previous });
    const long = engine === 'manual' && estimateTokens(whole.input) > TOO_LONG;
    return {
      review: long ? buildReview(board, { now, stepIds, level, compactTo: COMPACT_TOKENS, previous }) : whole,
      heavy: long,
    };
    // `stepIds` is made fresh each time; what it is made from is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, now, chosen, level, engine]);
  const filled = useMemo(() => stepsWithContent(first.input), [first]);
  const tokens = useMemo(
    () => (engine === 'manual' ? promptTokens(buildPrompt(review.input, { tone, depth })) : 0),
    [engine, review, tone, depth],
  );
  const manual = engine === 'manual';
  const local = engine === 'local';
  const getKey = local ? 'preflight.getLocal' : 'preflight.get';
  const lints = first.input.lints;

  async function copyPrompt() {
    setDrawing(true);
    try {
      let images: ReviewImage[] = [];
      if (!textOnly) {
        try {
          images = await boardPictures(board);
        } catch (error) {
          logError('pictures not drawn', error);
        }
      }
      const prompt = buildPrompt(review.input, { tone, depth, pictures: pictureNames(images) });
      // With no pictures to draw, this is still inside the click; with them the person copies it by hand.
      const done = images.length || deep ? null : await copyText(prompt);
      const what = t('paste.prompt');
      const pasted = done ? { what } : { what, fallback: prompt };
      setPasting({ images, initial: done === null ? null : pasted });
    } finally {
      setDrawing(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className={`${app.dialog} ${styles.wideDialog}`}
      aria-labelledby="preflight"
      onClose={onCancel}
      // Keys pressed here are not meant for the board behind.
      onKeyDown={(event) => event.stopPropagation()}
    >
      {pasting ? (
        <PasteStage
          review={review}
          options={{ tone, depth }}
          images={pasting.images}
          stepwise={deep}
          heavy={heavy}
          initial={pasting.initial}
          onBack={() => setPasting(null)}
          onCancel={onCancel}
          onSave={(events) => onSaveManual(review, events, { tone, depth, deep })}
        />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (manual) void copyPrompt();
            else if (local) onLocal(review);
            else onBuiltin(review);
          }}
        >
          <h2 id="preflight">{t('preflight.title')}</h2>
          <fieldset className={styles.group}>
            <legend>{t('preflight.engine')}</legend>
            {ENGINE_CHOICES.filter((choice) => choice !== 'local' || localUsable).map((choice) => (
              <label key={choice} className={styles.choice}>
                <input
                  type="radio"
                  name="engine"
                  checked={engine === choice}
                  onChange={() => change({ engine: choice })}
                />
                <span>
                  {t(`preflight.engines.${choice}.name`)}
                  <span className={interview.note}> {t(`preflight.engines.${choice}.about`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className={interview.note}>
            {manual
              ? t('preflight.tokens', { size: tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : tokens })
              : t('preflight.local')}
          </p>
          <fieldset className={styles.group}>
            <legend>{t('preflight.steps')}</legend>
            {first.input.framework.steps.map((step) => (
              <label key={step.id} className={interview.check}>
                <input
                  type="checkbox"
                  checked={chosen.has(step.id)}
                  onChange={(event) =>
                    setChosen((now) => {
                      const next = new Set(now);
                      if (event.target.checked) next.add(step.id);
                      else next.delete(step.id);
                      return next;
                    })
                  }
                />
                {step.title}
                {!filled.has(step.id) && <span className={interview.note}> {t('preflight.nothing')}</span>}
              </label>
            ))}
          </fieldset>
          <div className={styles.fields}>
            <label>
              {t('preflight.level')}
              <select
                className={interview.input}
                value={level}
                onChange={(event) => setLevel(event.target.value as typeof level)}
              >
                {LEVELS.map((one) => (
                  <option key={one} value={one}>
                    {t(`preflight.levels.${one}`)}
                  </option>
                ))}
              </select>
            </label>
            {manual && (
              <>
                <label>
                  {t('preflight.tone')}
                  <select
                    className={interview.input}
                    value={tone}
                    onChange={(event) => change({ tone: event.target.value as typeof tone })}
                  >
                    {TONES.map((one) => (
                      <option key={one} value={one}>
                        {t(`preflight.tones.${one}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('preflight.depth')}
                  <select
                    className={interview.input}
                    value={depth}
                    onChange={(event) => change({ depth: event.target.value as typeof depth })}
                  >
                    {DEPTHS.map((one) => (
                      <option key={one} value={one}>
                        {t(`preflight.depths.${one}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </div>
          {manual && (
            <>
              <fieldset className={styles.group}>
                <legend>{t('preflight.run')}</legend>
                {([false, true] as const).map((one) => (
                  <label key={String(one)} className={styles.choice}>
                    <input
                      type="radio"
                      name="run"
                      checked={deep === one}
                      onChange={() => change({ deep: one })}
                    />
                    <span>{t(one ? 'preflight.deep' : 'preflight.standard')}</span>
                  </label>
                ))}
              </fieldset>
              <label className={interview.check}>
                <input
                  type="checkbox"
                  checked={textOnly}
                  onChange={(event) => change({ textOnly: event.target.checked })}
                />
                {t('preflight.textOnly')}
              </label>
            </>
          )}
          {lints.length > 0 && (
            <details>
              <summary>{t('preflight.gentle', { count: lints.length })}</summary>
              <ul>
                {lints.map((lint, i) => (
                  <li key={`${lint.id} ${i}`}>{lint.message}</li>
                ))}
              </ul>
              <p className={interview.note}>{t('preflight.tidy')}</p>
            </details>
          )}
          {manual && (
            <details>
              <summary>{t('preflight.copied')}</summary>
              <pre // NOSONAR: a box that scrolls must take the keyboard, or its words cannot be read without a pointer
                className={styles.preview}
                tabIndex={0}
              >
                {JSON.stringify({ ...review.input, images: [] }, null, 1)}
              </pre>
              <p className={interview.note}>{t('preflight.onlyThis')}</p>
            </details>
          )}
          {local && (
            <div className={styles.group}>
              <LocalModelCard onClose={onCancel} embedded />
            </div>
          )}
          <div className={`${app.actions} ${styles.foot}`}>
            <button
              type="submit"
              className={app.primary}
              disabled={!stepIds.length || drawing || (local && !isReady(model))}
            >
              {manual ? t('preflight.copyPrompt') : t(getKey)}
            </button>
            {!manual && (
              <button type="button" className={app.button} onClick={() => change({ engine: 'manual' })}>
                {t('preflight.copyInstead')}
              </button>
            )}
            <button type="button" className={app.button} onClick={onCancel}>
              {t('preflight.cancel')}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
