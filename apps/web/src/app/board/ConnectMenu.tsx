/** The searchable list shown where quick connect dropped an arrow on empty canvas (section 4.5). */
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import styles from './board.module.css';
import { COMPONENTS } from './components';

const STEPS: Partial<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };

export function ConnectMenu({ editor, x, y }: Readonly<{ editor: Editor; x: number; y: number }>) {
  const { t } = useTranslation();
  const box = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wanted = query.trim().toLowerCase();
  const matches = COMPONENTS.filter((component) => component.name.toLowerCase().includes(wanted));
  const current = Math.min(active, matches.length - 1);

  useLayoutEffect(() => {
    const node = box.current!;
    const room = node.offsetParent!.getBoundingClientRect();
    node.style.left = `${Math.max(4, Math.min(x + 8, room.width - node.offsetWidth - 4))}px`;
    node.style.top = `${Math.max(4, Math.min(y + 8, room.height - node.offsetHeight - 4))}px`;
    node.querySelector('input')!.focus({ preventScroll: true });
  }, [x, y]);

  return (
    <dialog ref={box} open className={styles.popup} aria-label={t('connect.label')}>
      <input
        className={styles.input}
        role="combobox"
        aria-expanded="true"
        aria-controls="connect-list"
        aria-activedescendant={matches[current] ? `connect-${matches[current].kind}` : undefined}
        aria-label={t('connect.search')}
        placeholder={t('connect.search')}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          const step = STEPS[event.key] ?? 0;
          if (step && matches.length) setActive((current + step + matches.length) % matches.length);
          else if (event.key === 'Enter' && matches[current]) editor.chooseComponent(matches[current]);
          else if (event.key === 'Escape') editor.finishConnect();
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
      />
      <ul id="connect-list" className={styles.list} role="listbox" aria-label={t('connect.label')}>
        {matches.map((component, i) => (
          <li
            key={component.kind}
            id={`connect-${component.kind}`}
            className={styles.item}
            role="option"
            aria-selected={i === current}
            // The search field keeps the focus, so the arrow keys go on working.
            tabIndex={-1}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => editor.chooseComponent(component)}
            // For assistive technology that moves the focus onto the option itself.
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') editor.chooseComponent(component);
            }}
          >
            {component.name}
          </li>
        ))}
      </ul>
      {!matches.length && <output>{t('connect.none')}</output>}
    </dialog>
  );
}
