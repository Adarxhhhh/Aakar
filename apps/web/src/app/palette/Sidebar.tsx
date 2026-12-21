/** The component library down the left side (section 5.3), with the templates under it. */
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import { COMPONENTS, GROUPS, type ComponentDef } from '../../palette/catalogue';
import { search } from '../../palette/search';
import { TEMPLATES } from '../../palette/templates';
import type { Session } from '../../storage/session';
import { COMPONENT_MIME } from '../board/useClipboard';
import { ComponentIcon } from './ComponentIcon';
import { insertSaved } from './insert';
import styles from './palette.module.css';
import { useTemplates } from './useTemplates';

const CHOICES = COMPONENTS.map((def) => ({ def, label: def.name, words: [...def.tech, ...def.also] }));
const STEPS: Partial<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };

/** The technology the search names, so that "kafka" places a stream log that says Kafka. */
export function techNamed(def: ComponentDef, query: string): string | undefined {
  const wanted = query.trim().toLowerCase();
  return wanted.length > 2 ? def.tech.find((tech) => tech.toLowerCase().startsWith(wanted)) : undefined;
}

function Row({
  editor,
  def,
  tech,
  current,
  onPlaced,
}: Readonly<{ editor: Editor; def: ComponentDef; tech?: string; current?: boolean; onPlaced: () => void }>) {
  const drag = (event: DragEvent) => {
    event.dataTransfer.setData(COMPONENT_MIME, def.kind);
    event.dataTransfer.effectAllowed = 'copy';
  };
  return (
    <li>
      <button
        type="button"
        id={`component-${def.kind}`}
        className={styles.row}
        aria-current={current}
        draggable
        onDragStart={drag}
        onClick={() => {
          editor.placeComponent(def.kind, { tech });
          onPlaced();
        }}
      >
        <ComponentIcon kind={def.kind} />
        <span>{def.name}</span>
        {tech && <span className={styles.tech}>{tech}</span>}
      </button>
    </li>
  );
}

function SaveTemplate({
  editor,
  session,
  selected,
  onSaved,
}: Readonly<{ editor: Editor; session: Session; selected: number; onSaved: () => void }>) {
  const { t } = useTranslation();
  const [name, setName] = useState<string | null>(null);

  if (name === null || !selected) {
    return (
      <>
        <button type="button" className={styles.button} disabled={!selected} onClick={() => setName('')}>
          {t('palette.save')}
        </button>
        {!selected && <p className={styles.hint}>{t('palette.saveHint')}</p>}
      </>
    );
  }
  return (
    <form
      className={styles.saving}
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        void session.saveTemplate(name).then((saved) => {
          if (!saved) session.notify({ key: 'palette.notSaved' });
          onSaved();
        });
        setName(null);
        editor.finish();
      }}
    >
      <input
        className={styles.input}
        aria-label={t('palette.templateName')}
        placeholder={t('palette.templateName')}
        maxLength={60}
        value={name}
        // Opened by the button just pressed, so this is where the typing goes.
        ref={(input) => input?.focus()}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setName(null);
        }}
      />
      <button type="submit" className={styles.button} disabled={!name.trim()}>
        {t('palette.keep')}
      </button>
    </form>
  );
}

function Templates({
  editor,
  session,
  boardId,
  selected,
}: Readonly<{ editor: Editor; session: Session; boardId: string | null; selected: number }>) {
  const { t } = useTranslation();
  const [saved, refresh] = useTemplates(session, boardId);
  const [removing, setRemoving] = useState<string | null>(null);

  return (
    <details className={styles.group}>
      <summary>{t('palette.templates')}</summary>
      <ul className={styles.list}>
        {TEMPLATES.map((template) => (
          <li key={template.id}>
            <button type="button" className={styles.row} onClick={() => editor.insertTemplate(template)}>
              {template.name}
            </button>
          </li>
        ))}
        {saved.map((template) => (
          <li key={template.id} className={styles.saved}>
            <button type="button" className={styles.row} onClick={() => void insertSaved(editor, template)}>
              {template.name}
            </button>
            {/* Asked twice, since a template cannot be brought back. */}
            <button
              type="button"
              className={styles.remove}
              aria-label={t(removing === template.id ? 'palette.reallyRemove' : 'palette.remove', {
                name: template.name,
              })}
              onBlur={() => setRemoving(null)}
              onClick={() => {
                if (removing !== template.id) setRemoving(template.id);
                else void session.removeTemplate(template.id).then(refresh);
              }}
            >
              {removing === template.id ? t('palette.sure') : '×'}
            </button>
          </li>
        ))}
      </ul>
      <SaveTemplate editor={editor} session={session} selected={selected} onSaved={refresh} />
    </details>
  );
}

export function Sidebar({
  editor,
  session,
  boardId,
  selected,
  find,
  onPlaced,
}: Readonly<{
  editor: Editor;
  session: Session;
  boardId: string | null;
  selected: number;
  /** Goes up each time the search is asked for. */
  find: number;
  /** Called once a component has been placed. */
  onPlaced: () => void;
}>) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const searching = query.trim().length > 0;
  const matches = searching ? search(query, CHOICES) : [];
  const current = matches[Math.min(active, matches.length - 1)]?.def;

  useEffect(() => {
    if (find) field.current?.select();
    if (find) field.current?.focus();
  }, [find]);

  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  return (
    <aside className={styles.sidebar} aria-label={t('palette.label')}>
      <input
        ref={field}
        type="search"
        className={styles.input}
        aria-label={t('palette.find')}
        placeholder={t('palette.placeholder')}
        aria-controls="component-list"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          const step = STEPS[event.key] ?? 0;
          if (step && matches.length) {
            setActive((Math.min(active, matches.length - 1) + step + matches.length) % matches.length);
          } else if (event.key === 'Enter' && current) {
            editor.placeComponent(current.kind, { tech: techNamed(current, query) });
            onPlaced();
            // Ready for the next one.
            field.current?.select();
          } else if (event.key === 'Escape') {
            setQuery('');
            field.current?.blur();
          } else return;
          event.preventDefault();
        }}
      />
      <div ref={list} id="component-list" className={styles.scroll}>
        {searching ? (
          <>
            <ul className={styles.list}>
              {matches.map(({ def }) => (
                <Row
                  key={def.kind}
                  editor={editor}
                  def={def}
                  tech={techNamed(def, query)}
                  current={def === current}
                  onPlaced={onPlaced}
                />
              ))}
            </ul>
            {!matches.length && <p className={styles.hint}>{t('palette.none')}</p>}
          </>
        ) : (
          <>
            {GROUPS.map((group) => (
              <details key={group.id} className={styles.group} open>
                <summary>{group.name}</summary>
                <ul className={styles.list}>
                  {group.components.map((def) => (
                    <Row key={def.kind} editor={editor} def={def} onPlaced={onPlaced} />
                  ))}
                </ul>
              </details>
            ))}
            {!GROUPS.length && <p className={styles.hint}>{t('palette.broken')}</p>}
            <Templates editor={editor} session={session} boardId={boardId} selected={selected} />
          </>
        )}
      </div>
    </aside>
  );
}
