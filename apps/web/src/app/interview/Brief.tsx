/** The Starting point card (section 6.2): what the product is, to read or to rewrite. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { briefSchema, emptyBrief, type ProblemBrief } from '../../interview/problems';
import styles from './interview.module.css';

const LISTS = ['keyActions', 'scaleNotes', 'askTheInterviewer'] as const;

/** What a board holds, if it is a card this version can read. */
export function briefOf(stored: unknown): ProblemBrief | null {
  const result = briefSchema.safeParse(stored);
  return result.success ? result.data : null;
}

export const isBlank = (brief: ProblemBrief): boolean =>
  !brief.whatItIs.trim() && LISTS.every((name) => brief[name].every((line) => !line.trim()));

/** The lines that say something, each keyed by its words and by which time round they are. */
const keyed = (lines: readonly string[]) => {
  const said = lines.filter((line) => line.trim());
  return said.map((line, at) => ({
    line,
    key: `${said.slice(0, at).filter((earlier) => earlier === line).length}:${line}`,
  }));
};

export function BriefText({ brief }: Readonly<{ brief: ProblemBrief }>) {
  const { t } = useTranslation();
  return (
    <div className={styles.brief}>
      {brief.whatItIs && <p>{brief.whatItIs}</p>}
      {LISTS.map((name) => {
        const lines = keyed(brief[name]);
        if (!lines.length) return null;
        return (
          <section key={name}>
            <h4>{t(`brief.${name}`)}</h4>
            <ul>
              {lines.map(({ line, key }) => (
                <li key={key}>{line}</li>
              ))}
            </ul>
          </section>
        );
      })}
      <p className={styles.note}>{t(`brief.source.${brief.source}`)}</p>
    </div>
  );
}

/** One line of each list to a line of the box; at most twelve, as a file may hold. */
export function BriefFields({
  brief,
  onChange,
}: Readonly<{ brief: ProblemBrief; onChange: (brief: ProblemBrief) => void }>) {
  const { t } = useTranslation();
  const change = (patch: Partial<ProblemBrief>) =>
    onChange({
      whatItIs: brief.whatItIs,
      keyActions: brief.keyActions,
      scaleNotes: brief.scaleNotes,
      askTheInterviewer: brief.askTheInterviewer,
      ...patch,
      source: 'written_by_user',
    });
  return (
    <>
      <label className={styles.text}>
        <span>{t('brief.whatItIs')}</span>
        <textarea
          className={styles.input}
          rows={3}
          maxLength={2000}
          placeholder={t('brief.ask.whatItIs')}
          value={brief.whatItIs}
          onChange={(event) => change({ whatItIs: event.target.value })}
        />
      </label>
      {LISTS.map((name) => (
        <label key={name} className={styles.text}>
          <span>{t('brief.perLine', { name: t(`brief.${name}`) })}</span>
          <textarea
            className={styles.input}
            rows={4}
            placeholder={t(`brief.ask.${name}`)}
            value={brief[name].join('\n')}
            onChange={(event) =>
              change({
                [name]: event.target.value
                  .split('\n')
                  .slice(0, 12)
                  .map((line) => line.slice(0, 2000)),
              })
            }
          />
        </label>
      ))}
    </>
  );
}

export function BriefCard({
  brief,
  readOnly,
  onChange,
}: Readonly<{ brief: ProblemBrief | null; readOnly: boolean; onChange: (brief: ProblemBrief) => void }>) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const shown = brief ?? emptyBrief();

  return (
    <section className={styles.card} aria-label={t('brief.title')}>
      <h3>{t('brief.title')}</h3>
      {editing ? <BriefFields brief={shown} onChange={onChange} /> : null}
      {!editing &&
        (isBlank(shown) ? <p className={styles.note}>{t('brief.none')}</p> : <BriefText brief={shown} />)}
      {!readOnly && (
        <button type="button" className={styles.action} onClick={() => setEditing(!editing)}>
          {t(editing ? 'brief.done' : 'brief.edit')}
        </button>
      )}
    </section>
  );
}
