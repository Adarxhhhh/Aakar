/** The second half of the pre-flight dialog for Copy and paste: the prompt, and a box for the reply (section 10.5). */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readReply } from '../../ai/parse';
import { buildPrompt, buildStepPrompts, repairRequest, type PromptOptions } from '../../ai/prompt';
import type { ReviewEvent } from '../../review/events';
import { pictureNames } from '../../review/packet';
import type { Review } from '../../serialize/reviewInput';
import type { ReviewImage } from '../../serialize/types';
import app from '../App.module.css';
import interview from '../interview/interview.module.css';
import { download } from '../download';
import { copyImage, copyText } from './clipboard';
import styles from './feedback.module.css';
import { pngOf } from './pictures';

interface Props {
  review: Review;
  options: Pick<PromptOptions, 'tone' | 'depth'>;
  /** Pictures to go with the text, drawn already; none for text only. */
  images: readonly ReviewImage[];
  stepwise: boolean;
  /** The text is too long for one message, so one for each step is offered as well. */
  heavy: boolean;
  /** What was copied on the way here, if anything. */
  initial: Copied | null;
  onBack: () => void;
  onCancel: () => void;
  onSave: (events: ReviewEvent[]) => void;
}

/** Something copied, or the text to copy by hand where the browser would not. */
export interface Copied {
  what: string;
  fallback?: string;
}

export function PasteStage({
  review,
  options,
  images,
  stepwise,
  heavy,
  initial,
  onBack,
  onCancel,
  onSave,
}: Readonly<Props>) {
  const { t } = useTranslation();
  const [pasted, setPasted] = useState('');
  const [copied, setCopied] = useState<Copied | null>(initial);
  const [byStep, setByStep] = useState(stepwise);
  const { input, ids } = review;
  const pictures = useMemo(() => pictureNames(images), [images]);
  const full = useMemo(() => buildPrompt(input, { ...options, pictures }), [input, options, pictures]);
  const steps = useMemo(() => buildStepPrompts(input, { ...options, pictures }), [input, options, pictures]);
  const reading = useMemo(() => readReply(pasted, input, ids), [pasted, input, ids]);

  const copy = async (text: string, what: string) =>
    setCopied((await copyText(text)) ? { what } : { what, fallback: text });
  const copyPicture = async (image: ReviewImage, label: string) =>
    setCopied((await copyImage(pngOf(image))) ? { what: label } : { what: t('paste.imageRefused') });

  return (
    <>
      <h2 id="preflight">{t('paste.title')}</h2>
      <ol className={styles.steps}>
        <li>{t('paste.one')}</li>
        <li>{t('paste.two')}</li>
        <li>{t('paste.three')}</li>
      </ol>
      <div className={styles.row}>
        {!byStep && (
          <button type="button" className={app.primary} onClick={() => void copy(full, t('paste.prompt'))}>
            {t('paste.copyPrompt')}
          </button>
        )}
        {heavy && !byStep && (
          <button type="button" className={app.button} onClick={() => setByStep(true)}>
            {t('paste.stepByStep')}
          </button>
        )}
      </div>
      {heavy && !byStep && <p className={interview.note}>{t('paste.heavy')}</p>}
      {byStep && (
        <ul className={styles.list}>
          {steps.map((one, i) => (
            <li key={one.stepId}>
              <button
                type="button"
                className={app.button}
                onClick={() => void copy(one.prompt, t('paste.stepPrompt', { title: one.title }))}
              >
                {t('paste.copyStep', { number: i + 1, title: one.title })}
              </button>
            </li>
          ))}
        </ul>
      )}
      {images.length > 0 && (
        <section aria-label={t('paste.pictures')}>
          <h3>{t('paste.pictures')}</h3>
          <p className={interview.note}>{t('paste.picturesHow')}</p>
          <ul className={styles.list}>
            {images.map((image, i) => (
              <li key={image.id} className={styles.row}>
                <span>{pictures[i]!.file}</span>
                <button
                  type="button"
                  className={app.button}
                  onClick={() => void copyPicture(image, pictures[i]!.file)}
                >
                  {t('paste.copyImage')}
                  <span className={interview.hidden}> {pictures[i]!.file}</span>
                </button>
                <button
                  type="button"
                  className={app.button}
                  onClick={() =>
                    download({
                      name: pictures[i]!.file,
                      blob: new Blob([pngOf(image) as Uint8Array<ArrayBuffer>], { type: 'image/png' }),
                    })
                  }
                >
                  {t('paste.downloadPng')}
                  <span className={interview.hidden}> {pictures[i]!.file}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <output aria-live="polite" className={styles.state}>
        {copied && !copied.fallback && t('paste.copied', { what: copied.what })}
        {copied?.fallback && t('paste.refused')}
      </output>
      {copied?.fallback && (
        <textarea
          className={interview.input}
          readOnly
          rows={6}
          aria-label={t('paste.byHand')}
          value={copied.fallback}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
      <label className={styles.paste}>
        <span>{t('paste.reply')}</span>
        <textarea
          className={interview.input}
          rows={8}
          spellCheck={false}
          value={pasted}
          onChange={(event) => setPasted(event.target.value)}
        />
      </label>
      <p className={interview.note}>{t('paste.twice')}</p>
      <div aria-live="polite" className={styles.state}>
        {reading.found.length > 0 && (
          <p>{t('paste.read', { found: reading.found.length, total: Object.keys(input.rubric).length })}</p>
        )}
        {reading.problems.length > 0 && (
          <ul>
            {reading.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}
      </div>
      <div className={`${app.actions} ${styles.foot}`}>
        <button
          type="button"
          className={app.primary}
          disabled={!reading.found.length}
          onClick={() => onSave(reading.events)}
        >
          {reading.found.length > 0 && reading.missing.length > 0 ? t('paste.saveWhat') : t('paste.save')}
        </button>
        {reading.problems.length > 0 && (
          <button
            type="button"
            className={app.button}
            onClick={() => void copy(repairRequest(reading.problems), t('paste.repair'))}
          >
            {t('paste.copyRepair')}
          </button>
        )}
        <button type="button" className={app.button} onClick={onBack}>
          {t('paste.back')}
        </button>
        <button type="button" className={app.button} onClick={onCancel}>
          {t('preflight.cancel')}
        </button>
      </div>
      <p className={interview.note}>
        {reading.missing.length > 0 && reading.found.length > 0 && t('paste.interrupted')}
      </p>
    </>
  );
}
