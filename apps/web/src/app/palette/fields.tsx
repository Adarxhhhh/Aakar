/**
 * Form fields for the inspector. What is typed is kept here and applied when the field is left or
 * Enter is pressed, so that a word is one step to undo and not one for each letter.
 */
import { useState, type ReactNode } from 'react';
import styles from './palette.module.css';

/** The draft of a value that may also change from outside, as on undo. */
export function useDraft(value: string) {
  const [state, setState] = useState({ seen: value, draft: value });
  if (state.seen !== value) setState({ seen: value, draft: value });
  return [state.draft, (draft: string) => setState({ seen: value, draft })] as const;
}

export function Labelled({ name, children }: Readonly<{ name: string; children: ReactNode }>) {
  return (
    <label className={styles.field}>
      <span>{name}</span>
      {children}
    </label>
  );
}

export function TextField({
  name,
  value,
  onApply,
  suggestions,
  lines,
  maxLength = 200,
}: Readonly<{
  name: string;
  value: string;
  onApply: (value: string) => void;
  suggestions?: readonly string[];
  /** More than one makes a box for longer words. */
  lines?: number;
  maxLength?: number;
}>) {
  const [draft, setDraft] = useDraft(value);
  const apply = () => {
    if (draft !== value) onApply(draft);
  };
  const shared = {
    className: styles.input,
    value: draft,
    maxLength,
    onBlur: apply,
  };
  const listId = suggestions?.length ? `suggest-${name.replaceAll(' ', '-')}` : undefined;
  return (
    <Labelled name={name}>
      {lines ? (
        <textarea {...shared} rows={lines} onChange={(event) => setDraft(event.target.value)} />
      ) : (
        <input
          {...shared}
          list={listId}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') apply();
          }}
        />
      )}
      {listId && (
        <datalist id={listId}>
          {suggestions!.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
      )}
    </Labelled>
  );
}

/** A whole number with buttons either side. Empty means the least, which is not stored. */
export function Stepper({
  name,
  less,
  more,
  value,
  least,
  most,
  onApply,
}: Readonly<{
  name: string;
  less: string;
  more: string;
  value: number | undefined;
  least: number;
  most: number;
  onApply: (value: number | null) => void;
}>) {
  const [draft, setDraft] = useDraft(value === undefined ? '' : String(value));
  const set = (next: number) => onApply(Math.min(most, Math.max(least, Math.round(next))));
  const apply = () => {
    if (draft === (value === undefined ? '' : String(value))) return;
    const typed = Number(draft);
    if (!draft.trim()) onApply(null);
    else if (Number.isFinite(typed)) set(typed);
    else setDraft(value === undefined ? '' : String(value));
  };
  return (
    <div className={styles.field}>
      <span>{name}</span>
      <div className={styles.stepper}>
        <button
          type="button"
          className={styles.button}
          aria-label={less}
          onClick={() => set((value ?? least) - 1)}
        >
          −
        </button>
        <input
          className={styles.input}
          inputMode="numeric"
          aria-label={name}
          placeholder={String(least)}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={apply}
          onKeyDown={(event) => {
            if (event.key === 'Enter') apply();
          }}
        />
        <button
          type="button"
          className={styles.button}
          aria-label={more}
          onClick={() => set((value ?? least) + 1)}
        >
          +
        </button>
      </div>
    </div>
  );
}

export function Choice<T extends string>({
  name,
  value,
  options,
  label,
  none,
  onPick,
}: Readonly<{
  name: string;
  value: T | undefined;
  options: readonly T[];
  label: (option: T) => string;
  none: string;
  onPick: (option: T | null) => void;
}>) {
  return (
    <Labelled name={name}>
      <select
        className={styles.input}
        value={value ?? ''}
        onChange={(event) => onPick(options.find((option) => option === event.target.value) ?? null)}
      >
        <option value="">{none}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {label(option)}
          </option>
        ))}
      </select>
    </Labelled>
  );
}
