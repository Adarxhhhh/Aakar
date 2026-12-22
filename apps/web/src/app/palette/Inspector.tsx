/** What the selected component or arrow means (sections 5.1 and 5.4). */
import { useTranslation } from 'react-i18next';
import type { Editor, Inspect } from '../../editor/editor';
import { componentOf, type Field } from '../../palette/catalogue';
import { Choice, Stepper, TextField } from './fields';
import styles from './palette.module.css';

const PROTOCOLS = [
  'HTTP',
  'REST',
  'gRPC',
  'GraphQL',
  'WebSocket',
  'SSE',
  'TCP',
  'UDP',
  'SQL',
  'AMQP',
  'Kafka',
  'Custom',
] as const;
const ROLES = ['primary', 'replica', 'standby'] as const;
const CONSISTENCY = ['strong', 'eventual', 'causal'] as const;
const MODES = ['sync', 'async'] as const;

type Of<K extends Inspect['kind']> = Extract<Inspect, { kind: K }>;

function ComponentField({
  editor,
  field,
  inspect: { id, meta },
}: Readonly<{ editor: Editor; field: Field; inspect: Of<'component'> }>) {
  const { t } = useTranslation();
  const name = t(`inspector.${field}`);
  const set = (value: string | number | null) => editor.setComponentMeta(id, { [field]: value });

  switch (field) {
    case 'replicas':
    case 'shards':
      return (
        <Stepper
          name={name}
          less={t('inspector.fewer', { name })}
          more={t('inspector.more', { name })}
          value={meta[field]}
          least={1}
          most={field === 'replicas' ? 10_000 : 100_000}
          onApply={(value) => set(value === 1 ? null : value)}
        />
      );
    case 'role':
      return (
        <Choice
          name={name}
          value={meta.role}
          options={ROLES}
          label={(option) => t(`inspector.roles.${option}`)}
          none={t('inspector.unset')}
          onPick={set}
        />
      );
    case 'consistency':
      return (
        <Choice
          name={name}
          value={meta.consistency}
          options={CONSISTENCY}
          label={(option) => t(`inspector.levels.${option}`)}
          none={t('inspector.unset')}
          onPick={set}
        />
      );
    default:
      return (
        <TextField
          name={name}
          value={meta[field] ?? ''}
          onApply={set}
          suggestions={field === 'tech' ? componentOf(meta.kind)?.tech : undefined}
          lines={field === 'notes' ? 3 : undefined}
          maxLength={field === 'notes' ? 500 : 200}
        />
      );
  }
}

function ArrowFields({ editor, inspect }: Readonly<{ editor: Editor; inspect: Of<'arrow'> }>) {
  const { t } = useTranslation();
  const { id, meta, label } = inspect;
  return (
    <>
      <Choice
        name={t('inspector.protocol')}
        value={meta.protocol}
        options={PROTOCOLS}
        label={(option) => option}
        none={t('inspector.unset')}
        onPick={(protocol) => editor.setEdgeMeta(id, { protocol })}
      />
      <fieldset className={styles.modes}>
        <legend>{t('inspector.mode')}</legend>
        {MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            className={styles.button}
            aria-pressed={meta.mode === mode}
            onClick={() => editor.setEdgeMeta(id, { mode })}
          >
            {t(`inspector.modeIs.${mode}`)}
          </button>
        ))}
      </fieldset>
      <TextField
        name={t('inspector.label')}
        value={label}
        onApply={(words) => editor.setArrowLabel(id, words)}
      />
      <TextField
        name={t('inspector.qps')}
        value={meta.qps ?? ''}
        onApply={(qps) => editor.setEdgeMeta(id, { qps })}
      />
      <TextField
        name={t('inspector.payload')}
        value={meta.payload ?? ''}
        onApply={(payload) => editor.setEdgeMeta(id, { payload })}
      />
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={meta.seq !== undefined}
          onChange={(event) => editor.numberFlow(id, event.target.checked)}
        />
        {t('inspector.numbered')}
      </label>
      {meta.seq !== undefined && (
        <Stepper
          name={t('inspector.seq')}
          less={t('inspector.fewer', { name: t('inspector.seq') })}
          more={t('inspector.more', { name: t('inspector.seq') })}
          value={meta.seq}
          least={1}
          most={9999}
          onApply={(seq) => editor.setEdgeMeta(id, { seq })}
        />
      )}
      <button type="button" className={styles.button} onClick={() => editor.numberFlows()}>
        {t('inspector.numberAll')}
      </button>
    </>
  );
}

export function Inspector({
  editor,
  inspect,
  flat = false,
}: Readonly<{ editor: Editor; inspect: Inspect; flat?: boolean }>) {
  const { t } = useTranslation();
  const def = inspect.kind === 'component' ? componentOf(inspect.meta.kind) : undefined;
  // Zones and notes carry nothing to fill in.
  if (inspect.kind === 'component' && !def?.fields.length) return null;
  const title = inspect.kind === 'arrow' ? t('inspector.arrow') : def!.name;

  return (
    <aside
      className={flat ? `${styles.float} ${styles.flat}` : styles.float}
      aria-label={t('inspector.about', { name: title })}
    >
      <details open>
        <summary>{title}</summary>
        {/* Another element starts with fresh fields. */}
        <div key={inspect.id} className={styles.form}>
          {inspect.kind === 'arrow' ? (
            <ArrowFields editor={editor} inspect={inspect} />
          ) : (
            def!.fields.map((field) => (
              <ComponentField key={field} editor={editor} field={field} inspect={inspect} />
            ))
          )}
        </div>
      </details>
    </aside>
  );
}
