/**
 * A list to type into (section 6.5): Enter adds a row, Alt with an arrow or a drag moves one, and
 * Tab indents where the list has levels. Tab still leaves the list when there is nothing to indent.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './interview.module.css';

export interface Field {
  key: string;
  /** Left out where the list's own name says what a row is. */
  label?: string;
  example: string;
  multiline?: boolean;
  options?: readonly string[];
  /** Several values, typed with commas between. */
  several?: boolean;
}

/** As much as a file may hold (files/notes.ts). */
const MOST_ROWS = 1000;
const MOST_LETTERS = 10_000;
const DEEPEST = 3;
const INDENT = '  ';

const levelOf = (text: string) => Math.min(DEEPEST, Math.floor((text.length - text.trimStart().length) / 2));

/** A copy with one entry taken from where it was and put somewhere else. */
const moved = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

/** A copy with one entry put in at a place. */
const inserted = <T,>(list: readonly T[], at: number, entry: T): T[] => [
  ...list.slice(0, at),
  entry,
  ...list.slice(at),
];

/**
 * Rows are stored without any identity, so the list gives each an id to be drawn by, and moves the id
 * when it moves the row. What belongs to a row's box, such as a height dragged onto it, goes with it.
 */
function useRowIds(count: number) {
  const [held, setHeld] = useState<readonly number[]>([]);
  let last = Math.max(0, ...held);
  // A row not seen before, as when another board is opened, takes a number not yet in use.
  const ids = held.slice(0, count);
  while (ids.length < count) {
    last += 1;
    ids.push(last);
  }
  return { ids, unused: last + 1, setIds: setHeld };
}

export function Rows<T extends object>({
  name,
  items,
  fields,
  blank,
  onChange,
  indent = false,
}: Readonly<{
  name: string;
  items: readonly T[];
  fields: readonly Field[];
  blank: () => T;
  onChange: (items: T[]) => void;
  indent?: boolean;
}>) {
  const { t } = useTranslation();
  const list = useRef<HTMLUListElement>(null);
  const wanted = useRef<number | null>(null);
  const dragged = useRef<number | null>(null);
  // An empty list still shows somewhere to type.
  const rows: readonly T[] = items.length ? items : [blank()];
  const { ids, unused, setIds } = useRowIds(rows.length);

  useEffect(() => {
    if (wanted.current === null) return;
    const row = list.current?.children[wanted.current];
    const field = row?.querySelector<HTMLElement>('input, textarea, select');
    // Until the row is on the page, the wish stays, so that a render before it arrives does not lose it.
    if (!field) return;
    field.focus();
    wanted.current = null;
  });

  const read = (row: T, field: Field): string => {
    const value = (row as Record<string, unknown>)[field.key];
    if (Array.isArray(value)) return value.join(',');
    return typeof value === 'string' ? value : '';
  };
  const write = (index: number, field: Field, text: string) => {
    const value = field.several ? text.split(',') : text;
    onChange(rows.map((row, i) => (i === index ? { ...row, [field.key]: value } : row)));
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= rows.length || to === from) return;
    wanted.current = to;
    setIds(moved(ids, from, to));
    onChange(moved(rows, from, to));
  };
  const add = (after: number) => {
    if (rows.length >= MOST_ROWS) return;
    wanted.current = after + 1;
    setIds(inserted(ids, after + 1, unused));
    onChange(inserted(rows, after + 1, blank()));
  };
  const remove = (index: number) => {
    wanted.current = Math.max(0, index - 1);
    setIds(ids.filter((_, i) => i !== index));
    onChange(rows.filter((_, i) => i !== index));
  };

  const enter = (event: KeyboardEvent, index: number, field: Field) => {
    if (event.nativeEvent.isComposing) return;
    // In a field of several lines, plain Enter is a line of its own.
    if (field.options || (field.multiline && !(event.ctrlKey || event.metaKey))) return;
    event.preventDefault();
    add(index);
  };
  /** Takes away a row with nothing in it, from its first field. */
  const backspace = (event: KeyboardEvent, index: number, field: Field) => {
    const row = rows[index]!;
    if (field !== fields[0] || read(row, field) || rows.length === 1) return;
    if (fields.some((other) => !other.options && read(row, other))) return;
    event.preventDefault();
    remove(index);
  };
  const tab = (event: KeyboardEvent, index: number, field: Field) => {
    if (!indent || field !== fields[0]) return;
    const text = read(rows[index]!, field);
    const next = levelOf(text) + (event.shiftKey ? -1 : 1);
    if (next < 0 || next > DEEPEST || (!event.shiftKey && !text.trim())) return;
    event.preventDefault();
    write(index, field, INDENT.repeat(next) + text.trimStart());
  };
  const onKey = (event: KeyboardEvent, index: number, field: Field) => {
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      move(index, index + (event.key === 'ArrowUp' ? -1 : 1));
    } else if (event.key === 'Enter') enter(event, index, field);
    else if (event.key === 'Backspace') backspace(event, index, field);
    else if (event.key === 'Tab') tab(event, index, field);
  };

  return (
    <fieldset className={styles.list}>
      <legend>{name}</legend>
      <ul ref={list}>
        {rows.map((row, index) => (
          <li
            key={ids[index]}
            onDragOver={(event) => {
              if (dragged.current !== null) event.preventDefault();
            }}
            onDrop={(event) => {
              if (dragged.current === null) return;
              event.preventDefault();
              move(dragged.current, index);
              dragged.current = null;
            }}
          >
            <span
              className={styles.handle}
              aria-hidden="true"
              draggable
              onDragStart={(event) => {
                dragged.current = index;
                event.dataTransfer.setData('application/x-aakar-row', String(index));
              }}
              onDragEnd={() => (dragged.current = null)}
            >
              ⠿
            </span>
            <span className={fields.length > 1 ? styles.fields : styles.field}>
              {fields.map((field) => {
                const value = read(row, field);
                const level = indent && field === fields[0] ? levelOf(value) : 0;
                const label = t('interview.row', {
                  name: field.label ? `${name}: ${field.label}` : name,
                  number: index + 1,
                });
                const shared = {
                  'aria-label': label,
                  className: styles.input,
                  onKeyDown: (event: KeyboardEvent) => onKey(event, index, field),
                };
                if (field.options) {
                  return (
                    <select
                      key={field.key}
                      {...shared}
                      value={value}
                      onChange={(event) => write(index, field, event.target.value)}
                    >
                      {field.options.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  );
                }
                const Control = field.multiline ? 'textarea' : 'input';
                return (
                  <Control
                    key={field.key}
                    {...shared}
                    maxLength={MOST_LETTERS}
                    rows={field.multiline ? 2 : undefined}
                    placeholder={field.example}
                    style={level ? { marginInlineStart: level * 16 } : undefined}
                    // The indent is shown as space before the field, not typed into it.
                    value={level ? value.trimStart() : value}
                    onChange={(event) => write(index, field, INDENT.repeat(level) + event.target.value)}
                  />
                );
              })}
            </span>
            {items.length > 0 && (
              <button
                type="button"
                className={styles.remove}
                aria-label={t('interview.removeRow', { name, number: index + 1 })}
                onClick={() => remove(index)}
              >
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className={styles.action} onClick={() => add(rows.length - 1)}>
        {t('interview.addRow', { name })}
      </button>
    </fieldset>
  );
}

/** A list of plain lines, which may be indented. */
export function Lines({
  name,
  example,
  lines,
  onChange,
}: Readonly<{
  name: string;
  example: string;
  lines: readonly string[];
  onChange: (lines: string[]) => void;
}>) {
  return (
    <Rows
      name={name}
      items={lines.map((text) => ({ text }))}
      fields={[{ key: 'text', example }]}
      blank={() => ({ text: '' })}
      onChange={(rows) => onChange(rows.map((row) => row.text))}
      indent
    />
  );
}
