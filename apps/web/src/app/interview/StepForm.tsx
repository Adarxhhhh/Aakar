/** The notes of one step (section 6.5): forms for the usual framework, a list for the others. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import type { Notes } from '../../files/notes';
import { DEFAULT_FRAMEWORK } from '../../interview/frameworks';
import styles from './interview.module.css';
import { Lines, Rows } from './Rows';

type Change = (change: (notes: Notes) => Notes) => void;
type Section = Exclude<keyof Notes, 'custom'>;
type Of<K extends Section> = NonNullable<Notes[K]>;

const EMPTY: { [K in Section]: Of<K> } = {
  requirements: { functional: [], nonFunctional: [], outOfScope: [], assumptions: [], clarifyingQs: [] },
  core_entities: { entities: [] },
  api: { endpoints: [] },
  data_flow: { steps: [] },
  high_level_design: { decisions: [] },
  deep_dives: { topics: [] },
};

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'RPC', 'WS'] as const;
type Endpoint = Of<'api'>['endpoints'][number];

const sectionOf = <K extends Section>(notes: Notes, key: K): Of<K> => (notes[key] ?? EMPTY[key]) as Of<K>;

/** Changes part of one section, keeping the rest of the notes as they are. */
const into =
  <K extends Section>(update: Change, key: K) =>
  (patch: Partial<Of<K>>) =>
    update((notes) => ({ ...notes, [key]: { ...sectionOf(notes, key), ...patch } }));

function Text({
  label,
  example,
  value,
  onChange,
}: Readonly<{
  label: string;
  example: string;
  value: string | undefined;
  onChange: (text: string) => void;
}>) {
  return (
    <label className={styles.text}>
      <span>{label}</span>
      <textarea
        className={styles.input}
        rows={3}
        maxLength={10_000}
        placeholder={example}
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function Requirements({ notes, update }: Readonly<{ notes: Notes; update: Change }>) {
  const { t } = useTranslation();
  const own = sectionOf(notes, 'requirements');
  const set = into(update, 'requirements');
  return (
    <>
      <Lines
        name={t('notes.functional')}
        example={t('notes.eg.functional')}
        lines={own.functional}
        onChange={(functional) => set({ functional })}
      />
      <Rows
        name={t('notes.nonFunctional')}
        items={own.nonFunctional}
        fields={[
          { key: 'text', label: t('notes.quality'), example: t('notes.eg.quality') },
          { key: 'target', label: t('notes.target'), example: t('notes.eg.target') },
        ]}
        blank={() => ({ text: '' })}
        onChange={(nonFunctional) => set({ nonFunctional })}
      />
      <Lines
        name={t('notes.outOfScope')}
        example={t('notes.eg.outOfScope')}
        lines={own.outOfScope}
        onChange={(outOfScope) => set({ outOfScope })}
      />
      <Lines
        name={t('notes.assumptions')}
        example={t('notes.eg.assumptions')}
        lines={own.assumptions}
        onChange={(assumptions) => set({ assumptions })}
      />
      <Rows
        name={t('notes.questions')}
        items={own.clarifyingQs}
        fields={[
          { key: 'q', label: t('notes.question'), example: t('notes.eg.question') },
          { key: 'a', label: t('notes.answer'), example: t('notes.eg.answer') },
        ]}
        blank={() => ({ q: '' })}
        onChange={(clarifyingQs) => set({ clarifyingQs })}
      />
      {own.estimates && <p className={styles.note}>{t('notes.estimates')}</p>}
    </>
  );
}

function Entities({ notes, update }: Readonly<{ notes: Notes; update: Change }>) {
  const { t } = useTranslation();
  const set = into(update, 'core_entities');
  return (
    <Rows
      name={t('notes.entities')}
      items={sectionOf(notes, 'core_entities').entities}
      fields={[
        { key: 'name', label: t('notes.name'), example: t('notes.eg.entity') },
        { key: 'description', label: t('notes.description'), example: t('notes.eg.entityAbout') },
        { key: 'keyFields', label: t('notes.keyFields'), example: t('notes.eg.keyFields'), several: true },
      ]}
      blank={() => ({ name: '' })}
      onChange={(entities) => set({ entities })}
    />
  );
}

function Api({ notes, update }: Readonly<{ notes: Notes; update: Change }>) {
  const { t } = useTranslation();
  const own = sectionOf(notes, 'api');
  const set = into(update, 'api');
  return (
    <>
      <Rows<Endpoint>
        name={t('notes.endpoints')}
        items={own.endpoints}
        fields={[
          { key: 'method', label: t('notes.method'), example: '', options: METHODS },
          { key: 'path', label: t('notes.path'), example: t('notes.eg.path') },
          { key: 'request', label: t('notes.request'), example: t('notes.eg.request'), multiline: true },
          { key: 'response', label: t('notes.response'), example: t('notes.eg.response'), multiline: true },
          { key: 'notes', label: t('notes.notes'), example: t('notes.eg.endpointNotes') },
        ]}
        blank={() => ({ method: 'GET', path: '' })}
        onChange={(endpoints) => set({ endpoints })}
      />
      <Text
        label={t('notes.auth')}
        example={t('notes.eg.auth')}
        value={own.auth}
        onChange={(auth) => set({ auth })}
      />
      <Text
        label={t('notes.pagination')}
        example={t('notes.eg.pagination')}
        value={own.pagination}
        onChange={(pagination) => set({ pagination })}
      />
    </>
  );
}

function DataFlow({ notes, update }: Readonly<{ notes: Notes; update: Change }>) {
  const { t } = useTranslation();
  const set = into(update, 'data_flow');
  return (
    <Lines
      name={t('notes.flow')}
      example={t('notes.eg.flow')}
      lines={sectionOf(notes, 'data_flow').steps}
      onChange={(steps) => set({ steps })}
    />
  );
}

function Design({ notes, update }: Readonly<{ notes: Notes; update: Change }>) {
  const { t } = useTranslation();
  const own = sectionOf(notes, 'high_level_design');
  const set = into(update, 'high_level_design');
  return (
    <>
      <Text
        label={t('notes.summary')}
        example={t('notes.eg.summary')}
        value={own.summary}
        onChange={(summary) => set({ summary })}
      />
      <Rows
        name={t('notes.decisions')}
        items={own.decisions}
        fields={[
          { key: 'decision', label: t('notes.decision'), example: t('notes.eg.decision') },
          { key: 'reason', label: t('notes.reason'), example: t('notes.eg.reason') },
        ]}
        blank={() => ({ decision: '' })}
        onChange={(decisions) => set({ decisions })}
      />
    </>
  );
}

/** A frame on the board for one deep dive, and its entry in the notes (section 6.6). */
function NewDeepDive({ editor, update }: Readonly<{ editor: Editor; update: Change }>) {
  const { t } = useTranslation();
  const [topic, setTopic] = useState('');
  return (
    <form
      className={styles.newDive}
      onSubmit={(event) => {
        event.preventDefault();
        const title = topic.trim();
        if (!title) return;
        const frameId = editor.newDeepDive(t('notes.frameName', { topic: title }), 'deep_dives');
        if (!frameId) return;
        setTopic('');
        update((notes) => {
          const { topics } = sectionOf(notes, 'deep_dives');
          return {
            ...notes,
            deep_dives: { ...sectionOf(notes, 'deep_dives'), topics: [...topics, { title, frameId }] },
          };
        });
      }}
    >
      <input
        className={styles.input}
        aria-label={t('notes.topic')}
        placeholder={t('notes.eg.topic')}
        maxLength={150}
        value={topic}
        onChange={(event) => setTopic(event.target.value)}
      />
      <button type="submit" className={styles.action} disabled={!topic.trim()}>
        {t('notes.newDive')}
      </button>
    </form>
  );
}

function DeepDives({ notes, update }: Readonly<{ notes: Notes; update: Change }>) {
  const { t } = useTranslation();
  const own = sectionOf(notes, 'deep_dives');
  const set = into(update, 'deep_dives');
  const wrap = own.wrapUp ?? {};
  const parts = ['bottlenecks', 'failureModes', 'monitoring', 'futureWork'] as const;
  return (
    <>
      <Rows
        name={t('notes.topics')}
        items={own.topics}
        fields={[
          { key: 'title', label: t('notes.topic'), example: t('notes.eg.topic') },
          { key: 'notes', label: t('notes.notes'), example: t('notes.eg.diveNotes'), multiline: true },
          {
            key: 'tradeoffs',
            label: t('notes.tradeoffs'),
            example: t('notes.eg.tradeoffs'),
            multiline: true,
          },
        ]}
        blank={() => ({ title: '' })}
        onChange={(topics) => set({ topics })}
      />
      {parts.map((part) => (
        <Text
          key={part}
          label={t(`notes.${part}`)}
          example={t(`notes.eg.${part}`)}
          value={wrap[part]}
          onChange={(text) => set({ wrapUp: { ...wrap, [part]: text } })}
        />
      ))}
    </>
  );
}

const FORMS = {
  requirements: Requirements,
  core_entities: Entities,
  api: Api,
  data_flow: DataFlow,
  high_level_design: Design,
  deep_dives: DeepDives,
} as const;

export function StepForm({
  editor,
  frameworkId,
  step,
  notes,
  update,
}: Readonly<{
  editor: Editor;
  frameworkId: string;
  step: { id: string; title: string };
  notes: Notes;
  update: Change;
}>) {
  const { t } = useTranslation();
  const Form = frameworkId === DEFAULT_FRAMEWORK ? FORMS[step.id as Section] : undefined;
  return (
    <>
      {step.id === 'deep_dives' && <NewDeepDive editor={editor} update={update} />}
      {Form ? (
        <Form notes={notes} update={update} />
      ) : (
        <Lines
          name={t('notes.stepNotes', { name: step.title })}
          example={t('notes.eg.custom')}
          lines={notes.custom?.[step.id] ?? []}
          onChange={(lines) => update((now) => ({ ...now, custom: { ...now.custom, [step.id]: lines } }))}
        />
      )}
    </>
  );
}
