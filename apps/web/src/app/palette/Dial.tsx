/**
 * The component library (section 5.3) as half a wheel on the board's left edge. The components sit as
 * capsules round the arc and the wheel turns, by wheel, drag, arrow keys or search, to bring one to the
 * middle. Inside the curve are the search and the groups.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import { COMPONENTS, GROUPS, type ComponentDef } from '../../palette/catalogue';
import { search } from '../../palette/search';
import { COMPONENT_MIME } from '../board/useClipboard';
import { ComponentIcon } from './ComponentIcon';
import styles from './palette.module.css';
import { RAIL_TOP, TOOLBAR, wheelLayout } from './wheelLayout';

const CHOICES = COMPONENTS.map((def) => ({ def, label: def.name, words: [...def.tech, ...def.also] }));
const STEPS: Partial<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 };

/** Where the board is taken to be before it has been measured. */
const UNMEASURED = { width: 1280, height: 700, rail: false };
/** How far a closed wheel is turned, so that it spins in as it opens. */
const CLOSED_TURN = 48;
/** Pixels of wheel or of dragging that turn it by one capsule. */
const WHEEL_PX = 70;
const DRAG_PX = 40;
/** Pixels in a unit of the wheel's `deltaMode`: pixels, lines, pages. */
const WHEEL_UNIT = [1, 20, 400];

/** The technology the search names, so that "kafka" places a stream log that says Kafka. */
export function techNamed(def: ComponentDef, query: string): string | undefined {
  const wanted = query.trim().toLowerCase();
  return wanted.length > 2 ? def.tech.find((tech) => tech.toLowerCase().startsWith(wanted)) : undefined;
}

/** A group's first component, as a place to turn the wheel to. */
const FIRST_OF = new Map(GROUPS.map((group) => [group.id, COMPONENTS.indexOf(group.components[0]!)]));

interface Choice {
  def: ComponentDef;
  tech?: string;
}

export function Dial({
  editor,
  find,
  open,
  onClose,
  onPlaced,
}: Readonly<{
  editor: Editor;
  /** Goes up each time the search is asked for. */
  find: number;
  open: boolean;
  onClose: () => void;
  /** Called once a component has been placed. */
  onPlaced: () => void;
}>) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  /** A new list of components is laid out at once: its capsules are other ones, and have nowhere to turn from. */
  const [instant, setInstant] = useState(false);
  const root = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const refocus = useRef(false);
  const gesture = useRef({ wheel: 0, from: 0, at: 0, y: 0, dragging: false });
  const searching = query.trim().length > 0;
  // The wheel is measured to the room the board gives it, now and as the window is resized.
  const [room, setRoom] = useState(UNMEASURED);
  useEffect(() => {
    const element = root.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const watcher = new ResizeObserver(([entry]) => {
      const box = entry?.contentRect;
      if (box && box.width > 0 && box.height > 0) {
        // On a board with a rail of tools down its side, the wheel starts beside the rail (see palette.module.css).
        const rail = Number.parseFloat(getComputedStyle(element).left) > 0;
        setRoom((was) =>
          was.width === box.width && was.height === box.height && was.rail === rail
            ? was
            : { width: box.width, height: box.height, rail },
        );
      }
    });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);
  useEffect(() => {
    if (!instant) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setInstant(false));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [instant]);
  const layout = useMemo(() => wheelLayout(room.width, room.height, room.rail ? RAIL_TOP : TOOLBAR), [room]);
  // Mounted shut, it is drawn open a frame later, so that the wheel has somewhere to turn and slide from.
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(open));
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const choices: Choice[] = useMemo(
    () =>
      searching
        ? search(query, CHOICES).map(({ def }) => ({ def, tech: techNamed(def, query) }))
        : COMPONENTS.map((def) => ({ def })),
    [query, searching],
  );
  const at = Math.min(active, choices.length - 1);
  const current = choices[at]?.def;

  const turnTo = (to: number, moveFocus = false) => {
    refocus.current = moveFocus;
    setActive(Math.max(0, Math.min(choices.length - 1, to)));
  };
  const place = (choice: Choice) => {
    editor.placeComponent(choice.def.kind, { tech: choice.tech });
    onPlaced();
  };

  // Asked for with the keyboard, the search takes the typing; opened with the button, it does not.
  // (It may be put together by this very request, so the count it starts from is none.)
  const asked = useRef(0);
  useEffect(() => {
    if (!open || find === asked.current) return;
    asked.current = find;
    field.current?.select();
    field.current?.focus();
  }, [find, open]);

  // After the arrow keys turn the wheel, focus goes with the capsule that has come to the middle.
  useEffect(() => {
    if (!refocus.current || !current) return;
    refocus.current = false;
    buttons.current.get(current.kind)?.focus();
  }, [at, current]);

  const startDrag = (event: DragEvent, def: ComponentDef) => {
    event.dataTransfer.setData(COMPONENT_MIME, def.kind);
    event.dataTransfer.effectAllowed = 'copy';
  };

  /** The wheel of a mouse turns it from anywhere over it, capsules included. */
  const onWheel = (event: React.WheelEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest('input, details')) return;
    // Firefox counts a notch of the wheel in lines, and some mice in pages, rather than in pixels.
    gesture.current.wheel += event.deltaY * (WHEEL_UNIT[event.deltaMode] ?? 1);
    const whole = Math.trunc(gesture.current.wheel / WHEEL_PX);
    if (!whole) return;
    gesture.current.wheel -= whole * WHEEL_PX;
    turnTo(at + whole);
  };

  /** Turning by dragging on the wheel itself; a capsule or a field keeps its own clicks. */
  const grip = {
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      if ((event.target as HTMLElement).closest('button, input, summary, details, a, label')) return;
      gesture.current = { ...gesture.current, from: at, y: event.clientY, dragging: true };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      if (!gesture.current.dragging) return;
      // Dragging up brings the capsules from below to the middle.
      turnTo(gesture.current.from + Math.round((gesture.current.y - event.clientY) / DRAG_PX));
    },
    onPointerUp: () => {
      gesture.current.dragging = false;
    },
    onPointerCancel: () => {
      gesture.current.dragging = false;
    },
  };

  return (
    <aside // NOSONAR: the wheel is turned by a drag of the pointer, and the parts in it are buttons for the keyboard
      ref={root}
      className={styles.dial}
      data-open={open}
      data-drawn={drawn}
      data-compact={layout.compact || undefined}
      style={
        {
          '--r': `${layout.r}px`,
          '--cy': `${layout.cy}px`,
          '--disc-x': `${layout.discX}px`,
          '--disc-y': `${layout.discY}px`,
          '--reach': `${Math.round(layout.r * Math.sin((layout.fade * Math.PI) / 180))}px`,
          '--fade2': Math.round(layout.fade * layout.fade),
        } as CSSProperties
      }
      onWheel={onWheel}
      aria-label={t('palette.label')}
      inert={!open}
      onKeyDown={(event) => {
        const typing = event.target === field.current;
        if (event.key === 'Escape' && !typing) {
          onClose();
        } else if (!typing && STEPS[event.key] && (event.target as HTMLElement).closest(`.${styles.ring}`)) {
          turnTo(at + STEPS[event.key]!, true);
        } else if (
          !typing &&
          event.key === 'Home' &&
          (event.target as HTMLElement).closest(`.${styles.ring}`)
        ) {
          turnTo(0, true);
        } else if (
          !typing &&
          event.key === 'End' &&
          (event.target as HTMLElement).closest(`.${styles.ring}`)
        ) {
          turnTo(choices.length - 1, true);
        } else return;
        event.preventDefault();
      }}
    >
      <div className={styles.disc} {...grip} />
      <div className={styles.controls} {...grip}>
        <div className={styles.searchRow}>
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
              setInstant(true);
            }}
            onKeyDown={(event) => {
              const step = STEPS[event.key] ?? 0;
              if (step && choices.length) {
                turnTo(at + step);
              } else if (event.key === 'Enter' && choices[at]) {
                place(choices[at]);
                // Ready for the next one.
                field.current?.select();
              } else if (event.key === 'Escape') {
                setQuery('');
                field.current?.blur();
              } else return;
              event.preventDefault();
              event.stopPropagation();
            }}
          />
          <button type="button" className={styles.close} aria-label={t('palette.close')} onClick={onClose}>
            ×
          </button>
        </div>
        {searching ? (
          <p className={styles.hint} aria-live="polite">
            {choices.length ? t('palette.matches', { count: choices.length }) : t('palette.none')}
          </p>
        ) : (
          <>
            <ul className={styles.groups} aria-label={t('palette.groups')}>
              {GROUPS.map((group) => (
                <li key={group.id}>
                  <button
                    type="button"
                    className={styles.chip}
                    aria-current={current?.group === group.id}
                    onClick={() => turnTo(FIRST_OF.get(group.id) ?? 0)}
                  >
                    {group.name}
                  </button>
                </li>
              ))}
            </ul>
            <p className={styles.hint}>{t('palette.turn')}</p>
          </>
        )}
      </div>
      <div className={styles.orbit}>
        <ul
          id="component-list"
          className={styles.ring}
          data-instant={instant || undefined}
          aria-label={t('palette.components')}
        >
          {choices.map((choice, index) => {
            const turn = (index - at) * layout.spacing + (drawn ? 0 : CLOSED_TURN);
            const far = Math.abs(turn) > layout.fade;
            const { def, tech } = choice;
            return (
              <li
                key={def.kind}
                className={styles.capsule}
                data-far={far || undefined}
                style={{ '--d': turn } as CSSProperties}
              >
                <button
                  type="button"
                  id={`component-${def.kind}`}
                  ref={(button) => {
                    if (button) buttons.current.set(def.kind, button);
                    else buttons.current.delete(def.kind);
                  }}
                  className={styles.pill}
                  aria-current={index === at}
                  draggable
                  onDragStart={(event) => startDrag(event, def)}
                  onFocus={() => setActive(index)}
                  onClick={() => place(choice)}
                >
                  <ComponentIcon kind={def.kind} />
                  <span className={styles.pillName}>{def.name}</span>
                  {tech && <span className={styles.tech}>{tech}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
}
