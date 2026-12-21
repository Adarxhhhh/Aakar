/** Two reviews of one board side by side (section 9.6). */
import { useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { compare, trendOf, type Raised } from '../../review/compare';
import type { ReviewRecord } from '../../review/record';
import app from '../App.module.css';
import interview from '../interview/interview.module.css';
import styles from './feedback.module.css';

const TREND = { width: 240, height: 64, pad: 8 };

/** The overall scores in the order they were made, drawn as a line; the list is for those who cannot see it. */
function Trend({ records, now }: Readonly<{ records: readonly ReviewRecord[]; now: string }>) {
  const { t } = useTranslation();
  const points = trendOf(records);
  const { width, height, pad } = TREND;
  const at = (i: number, overall: number): [number, number] => [
    points.length > 1 ? pad + (i / (points.length - 1)) * (width - 2 * pad) : width / 2,
    height - pad - (overall / 100) * (height - 2 * pad),
  ];
  const label = t('compare.trend', { scores: points.map((point) => point.overall).join(', ') });
  return (
    <svg
      className={styles.trend}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <polyline points={points.map((point, i) => at(i, point.overall).join(',')).join(' ')} />
      {points.map((point, i) => (
        <circle
          key={point.id}
          r={4}
          cx={at(i, point.overall)[0]}
          cy={at(i, point.overall)[1]}
          data-now={point.id === now || undefined}
        />
      ))}
    </svg>
  );
}

function Group({
  heading,
  items,
  titleOf,
}: Readonly<{ heading: string; items: readonly Raised[]; titleOf: (stepId: string) => string }>) {
  const { t } = useTranslation();
  return (
    <section>
      <h4>
        {heading} ({items.length})
      </h4>
      {items.length === 0 ? (
        <p className={interview.note}>{t('compare.none')}</p>
      ) : (
        <ul className={styles.list}>
          {items.map(({ stepId, suggestion }) => (
            <li key={`${stepId} ${suggestion.id}`}>
              <strong>{suggestion.title}</strong> <span className={interview.note}>{titleOf(stepId)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const change = (delta: number | null, t: TFunction) => {
  if (delta === null) return t('compare.notBoth');
  if (delta === 0) return t('compare.same');
  return t(delta > 0 ? 'compare.up' : 'compare.down', { amount: Math.abs(delta) });
};

export function CompareView({
  list,
  initial,
  onClose,
}: Readonly<{ list: readonly ReviewRecord[]; initial: string; onClose: () => void }>) {
  const { t } = useTranslation();
  const [to, setTo] = useState(initial);
  const later = list.find((one) => one.id === to) ?? list.at(-1)!;
  const laterAt = list.indexOf(later);
  // The one before it, unless another has been picked.
  const [picked, setPicked] = useState<string | null>(null);
  const earlier = list.find((one) => one.id === picked && one !== later) ?? list[Math.max(0, laterAt - 1)]!;
  const result = compare(earlier, later);
  const titleOf = (stepId: string) =>
    later.input.framework.steps.find((one) => one.id === stepId)?.title ?? stepId;
  const describe = (one: ReviewRecord) =>
    t('feedback.entry', {
      number: list.indexOf(one) + 1,
      engine: t(`feedback.engine.${one.engine}`),
      score: one.scores.overall,
    });
  const choose = (name: string, value: string, set: (id: string) => void) => (
    <label className={styles.choose}>
      <span>{name}</span>
      <select className={interview.input} value={value} onChange={(event) => set(event.target.value)}>
        {list.map((one) => (
          <option key={one.id} value={one.id}>
            {describe(one)}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className={styles.compare}>
      <div className={styles.row}>
        <h3>{t('compare.title')}</h3>
        <button type="button" className={app.button} onClick={onClose}>
          {t('compare.back')}
        </button>
      </div>
      <div className={styles.row}>
        {choose(t('compare.from'), earlier.id, setPicked)}
        {choose(t('compare.to'), later.id, setTo)}
      </div>
      <p>
        {t('compare.overall', { before: result.overall.before, after: result.overall.after })}{' '}
        <strong>{change(result.overall.delta, t)}</strong>
      </p>
      <table>
        <caption className={interview.hidden}>{t('compare.steps')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('compare.step')}</th>
            <th scope="col">{t('compare.before')}</th>
            <th scope="col">{t('compare.after')}</th>
            <th scope="col">{t('compare.change')}</th>
          </tr>
        </thead>
        <tbody>
          {result.steps.map((step) => (
            <tr key={step.stepId}>
              <th scope="row">{titleOf(step.stepId)}</th>
              <td>{step.before ?? '–'}</td>
              <td>{step.after ?? '–'}</td>
              <td>{change(step.delta, t)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Group heading={t('compare.resolved')} items={result.resolved} titleOf={titleOf} />
      <Group heading={t('compare.stillOpen')} items={result.stillOpen} titleOf={titleOf} />
      <Group heading={t('compare.new')} items={result.added} titleOf={titleOf} />
      {list.length > 1 && (
        <section>
          <h4>{t('compare.trendTitle')}</h4>
          <Trend records={list} now={later.id} />
        </section>
      )}
    </div>
  );
}
