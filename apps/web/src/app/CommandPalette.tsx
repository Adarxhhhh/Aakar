/** Ctrl or Cmd K: type to find anything the app can do, recent choices first. */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BoardSummary } from '../storage/boards';
import type { Session } from '../storage/session';
import { logError } from '../shared/logger';
import { search } from '../palette/search';
import styles from './App.module.css';
import { commandsFor, type Command, type CommandSources } from './commands';
import { useTemplates } from './palette/useTemplates';
import { loadRecent, rememberRecent } from './recent';

/** More than this is for narrowing down, not for reading. */
const SHOWN = 50;
const STEPS: Partial<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };

export function CommandPalette({
  session,
  sources,
  onClose,
}: Readonly<{
  session: Session;
  sources: Omit<CommandSources, 't' | 'boards' | 'templates'>;
  onClose: () => void;
}>) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [recent] = useState(loadRecent);
  const [boards, setBoards] = useState<readonly BoardSummary[]>([]);
  const [templates] = useTemplates(session, sources.boardId);

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    session
      .boards()
      .then(setBoards)
      .catch((error: unknown) => logError('boards not listed', error));
  }, [session]);

  const all = commandsFor({ ...sources, t, boards, templates });
  const rank = (command: Command) => {
    const at = recent.indexOf(command.id);
    return at < 0 ? recent.length : at;
  };
  // Recent ones lead, and stay ahead of others that match as well as they do.
  const matches = search(
    query,
    [...all].sort((a, b) => rank(a) - rank(b)),
  ).slice(0, SHOWN);
  const current = Math.min(active, matches.length - 1);

  useEffect(() => {
    dialog.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current, query]);

  const run = (command: Command) => {
    rememberRecent(command.id);
    onClose();
    // After the dialog has gone and given the focus back, so the command can move it elsewhere.
    setTimeout(command.run, 0);
  };

  return (
    <dialog
      ref={dialog}
      className={`${styles.dialog} ${styles.commands}`}
      aria-label={t('commands.title')}
      onClose={onClose}
      // Keys pressed here are not meant for the board behind.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <input
        className={styles.search}
        role="combobox"
        aria-expanded="true"
        aria-controls="command-list"
        aria-activedescendant={matches[current] ? `command-${current}` : undefined}
        aria-label={t('commands.search')}
        placeholder={t('commands.search')}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          const step = STEPS[event.key] ?? 0;
          if (step && matches.length) setActive((current + step + matches.length) % matches.length);
          else if (event.key === 'Enter' && matches[current]) run(matches[current]);
          else return;
          event.preventDefault();
        }}
      />
      <ul id="command-list" className={styles.commandList} role="listbox" aria-label={t('commands.title')}>
        {matches.map((command, i) => (
          <li
            key={command.id}
            id={`command-${i}`}
            role="option"
            aria-selected={i === current}
            // The search field keeps the focus, so the arrow keys go on working.
            tabIndex={-1}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => run(command)}
            // For assistive technology that moves the focus onto the option itself.
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') run(command);
            }}
          >
            <span>{command.label}</span>
            {command.hint && <span className={styles.commandHint}>{command.hint}</span>}
          </li>
        ))}
      </ul>
      {!matches.length && <p className={styles.hint}>{t('commands.none')}</p>}
    </dialog>
  );
}
