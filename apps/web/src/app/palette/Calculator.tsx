/**
 * The back-of-envelope calculator (section 5.5). What is typed is kept with the board's Requirements
 * notes.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import {
  capacityText,
  estimate,
  parseAmount,
  PEAK_FACTOR,
  rounded,
  withResults,
  type Inputs,
  type Results,
} from '../../palette/estimate';
import type { Session } from '../../storage/session';
import { Labelled } from './fields';
import styles from './palette.module.css';

const AMOUNTS = [
  'dau',
  'actionsPerUserPerDay',
  'readWriteRatio',
  'avgPayloadBytes',
  'retentionYears',
  'replicationFactor',
  'peakFactor',
] as const;
type Name = (typeof AMOUNTS)[number];
type Typed = Partial<Record<Name, string>>;

const HINTS: Partial<Record<Name, string>> = {
  dau: '10m',
  actionsPerUserPerDay: '20',
  readWriteRatio: '100:1',
  avgPayloadBytes: '1k',
  retentionYears: '5',
  replicationFactor: '1',
  peakFactor: String(PEAK_FACTOR),
};

const ROWS: readonly (readonly [keyof Results, 'count' | 'bytes'])[] = [
  ['avgReadQps', 'count'],
  ['avgWriteQps', 'count'],
  ['peakReadQps', 'count'],
  ['peakWriteQps', 'count'],
  ['storagePerDayBytes', 'bytes'],
  ['totalStorageBytes', 'bytes'],
  ['bandwidthBytesPerSec', 'bytes'],
];

function inputsFrom(typed: Typed): Inputs {
  const inputs: Record<string, number | string> = {};
  for (const name of AMOUNTS) {
    const text = typed[name]?.trim();
    if (!text) continue;
    const value = name === 'readWriteRatio' ? text.slice(0, 20) : parseAmount(text);
    if (value !== undefined) inputs[name] = value;
  }
  return inputs;
}

export function Calculator({
  editor,
  session,
  readOnly,
  shown,
  onClose,
}: Readonly<{
  editor: Editor;
  session: Session;
  readOnly: boolean;
  /** False while it slides away, when it is no longer to be used. */
  shown: boolean;
  onClose: () => void;
}>) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState<Typed>(() => {
    const kept = session.estimates();
    return Object.fromEntries(
      AMOUNTS.flatMap((name) => (kept?.[name] === undefined ? [] : [[name, String(kept[name])]])),
    );
  });
  const results = estimate(inputsFrom(typed));
  const found = Object.keys(results).length > 0;

  const type = (name: Name, text: string) => {
    const next = { ...typed, [name]: text };
    setTyped(next);
    void session.saveEstimates(withResults(inputsFrom(next)));
  };

  return (
    <aside className={styles.float} data-shown={shown} inert={!shown} aria-label={t('calculator.title')}>
      <div className={styles.heading}>
        <h2>{t('calculator.title')}</h2>
        <button type="button" className={styles.button} onClick={onClose}>
          {t('calculator.close')}
        </button>
      </div>
      <div className={styles.form}>
        {AMOUNTS.map((name) => (
          <Labelled key={name} name={t(`calculator.input.${name}`)}>
            <input
              className={styles.input}
              value={typed[name] ?? ''}
              placeholder={HINTS[name]}
              maxLength={20}
              readOnly={readOnly}
              onChange={(event) => type(name, event.target.value)}
            />
          </Labelled>
        ))}
        <p className={styles.hint}>{t('calculator.shorthand')}</p>
        <dl className={styles.results}>
          {ROWS.map(([name, kind]) => (
            <div key={name}>
              <dt>{t(`calculator.result.${name}`)}</dt>
              <dd>{rounded(results[name], kind)}</dd>
              <dd className={styles.formula}>{t(`calculator.formula.${name}`)}</dd>
            </div>
          ))}
        </dl>
        <p className={styles.hint}>{t('calculator.rounding')}</p>
        <button
          type="button"
          className={styles.button}
          disabled={!found || readOnly}
          onClick={() => editor.insertCapacityBox(capacityText(results))}
        >
          {t('calculator.insert')}
        </button>
      </div>
    </aside>
  );
}
