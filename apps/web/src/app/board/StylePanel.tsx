import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { arrowheadSchema, type ElementOf } from '../../engine';
import type { Editor, PanelState } from '../../editor/editor';
import styles from './board.module.css';
import { ColourField } from './ColourField';
import { BACKGROUNDS, STROKES } from './palette';

function Choices<T extends string | number>(
  props: Readonly<{
    name: string;
    options: readonly T[];
    value: T | undefined;
    label: (option: T) => string;
    onPick: (option: T) => void;
  }>,
) {
  return (
    <fieldset className={styles.group}>
      <legend>{props.name}</legend>
      <div className={styles.row}>
        {props.options.map((option) => (
          <button
            key={option}
            type="button"
            className={styles.small}
            aria-pressed={props.value === option}
            onClick={() => props.onPick(option)}
          >
            {props.label(option)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Commands(props: Readonly<{ name: string; items: readonly (readonly [string, () => void])[] }>) {
  return (
    <fieldset className={styles.group}>
      <legend>{props.name}</legend>
      <div className={styles.row}>
        {props.items.map(([label, run]) => (
          <button key={label} type="button" className={styles.small} onClick={run}>
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const SIZES = [16, 20, 28, 36] as const;

function FontSize({ editor, value }: Readonly<{ editor: Editor; value: number | undefined }>) {
  const { t } = useTranslation();
  const apply = (text: string) => {
    if (text && Number(text) !== value) editor.setStyle({ fontSize: Number(text) });
  };
  return (
    <>
      <Choices
        name={t('style.size')}
        options={SIZES}
        value={value as (typeof SIZES)[number] | undefined}
        label={(option) => t(`style.sizes.${option}`)}
        onPick={(fontSize) => editor.setStyle({ fontSize })}
      />
      <input
        key={value}
        type="number"
        min="1"
        max="1000"
        className={styles.size}
        aria-label={t('style.sizeExact')}
        defaultValue={value === undefined ? '' : Math.round(value * 10) / 10}
        onBlur={(event) => {
          if (event.target.value !== event.target.defaultValue) apply(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') apply(event.currentTarget.value);
        }}
      />
    </>
  );
}

function Arrowhead(
  props: Readonly<{
    name: string;
    value: ElementOf<'arrow'>['endArrowhead'] | undefined;
    onPick: (head: ElementOf<'arrow'>['endArrowhead']) => void;
  }>,
) {
  const { t } = useTranslation();
  return (
    <label className={styles.group}>
      <span>{props.name}</span>
      <select
        className={styles.select}
        // An empty value shows when the selected arrows differ.
        value={props.value === undefined ? '' : (props.value ?? 'none')}
        onChange={(event) => {
          const { value } = event.target;
          props.onPick(value === 'none' ? null : arrowheadSchema.parse(value));
        }}
      >
        {props.value === undefined && <option value="" disabled />}
        {['none', ...arrowheadSchema.options].map((head) => (
          <option key={head} value={head}>
            {t(`style.head.${head}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Dragging the slider previews; letting go makes it one step to undo. */
function Opacity({ editor, value }: Readonly<{ editor: Editor; value: number | undefined }>) {
  const { t } = useTranslation();
  const slider = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = slider.current;
    const finish = () => editor.finishStyle();
    // React's onChange follows every movement; the native event fires once, at the end.
    input?.addEventListener('change', finish);
    return () => {
      input?.removeEventListener('change', finish);
      finish();
    };
  }, [editor]);

  return (
    <label className={styles.group}>
      <span>
        {t('style.opacity')} {value ?? ''}
      </span>
      <input
        ref={slider}
        type="range"
        min="0"
        max="100"
        step="10"
        value={value ?? 100}
        onChange={(event) => editor.setStyle({ opacity: Number(event.target.value) }, true)}
        onBlur={() => editor.finishStyle()}
      />
    </label>
  );
}

export function StylePanel({
  editor,
  panel,
  links,
  steps,
  docked = false,
}: Readonly<{
  editor: Editor;
  panel: PanelState;
  /** In the column above the library, rather than floating over the board. */
  docked?: boolean;
  /** What can be done with the selection as a whole. */
  links: { canGroup: boolean; canUngroup: boolean; onLink: (() => void) | null };
  /** The steps the selection can be moved to. */
  steps: readonly { id: string; title: string }[];
}>) {
  const { t } = useTranslation();
  const { style, selected } = panel;
  // Floating on a narrow screen, it shrinks to one button until it is asked for.
  const [open, setOpen] = useState(false);

  return (
    <aside
      className={docked ? styles.docked : styles.panel}
      aria-label={t('style.label')}
      data-open={docked || open}
    >
      {!docked && (
        <button
          type="button"
          className={styles.styleToggle}
          aria-expanded={open}
          onClick={() => setOpen((now) => !now)}
        >
          {t('style.label')}
        </button>
      )}
      {panel.colour && (
        <ColourField
          name={t('style.stroke')}
          value={style.strokeColor}
          quick={STROKES}
          onPick={(strokeColor) => editor.setStyle({ strokeColor })}
        />
      )}
      {panel.fill && (
        <>
          <ColourField
            name={t('style.background')}
            value={style.backgroundColor}
            quick={BACKGROUNDS}
            onPick={(backgroundColor) => editor.setStyle({ backgroundColor })}
          />
          <Choices
            name={t('style.fill')}
            options={['hachure', 'cross-hatch', 'zigzag', 'solid'] as const}
            value={style.fillStyle}
            label={(option) => t(`style.fillStyle.${option}`)}
            onPick={(fillStyle) => editor.setStyle({ fillStyle })}
          />
        </>
      )}
      {panel.outline && (
        <>
          <Choices
            name={t('style.width')}
            options={[1, 2, 4] as const}
            value={style.strokeWidth}
            label={(option) => t(`style.strokeWidth.${option}`)}
            onPick={(strokeWidth) => editor.setStyle({ strokeWidth })}
          />
          <Choices
            name={t('style.line')}
            options={['solid', 'dashed', 'dotted'] as const}
            value={style.strokeStyle}
            label={(option) => t(`style.strokeStyle.${option}`)}
            onPick={(strokeStyle) => editor.setStyle({ strokeStyle })}
          />
          <Choices
            name={t('style.sloppiness')}
            options={[0, 1, 2] as const}
            value={style.roughness}
            label={(option) => t(`style.roughness.${option}`)}
            onPick={(roughness) => editor.setStyle({ roughness })}
          />
        </>
      )}
      {panel.edges && (
        <Choices
          name={t('style.edges')}
          options={['sharp', 'round'] as const}
          value={style.edges}
          label={(option) => t(`style.edge.${option}`)}
          onPick={(edges) => editor.setStyle({ edges })}
        />
      )}
      {panel.arrow && (
        <>
          <Choices
            name={t('style.arrowKind')}
            options={['sharp', 'round', 'elbow'] as const}
            value={style.curve}
            label={(option) => t(`style.kind.${option}`)}
            onPick={(curve) => editor.setStyle({ curve })}
          />
          <Arrowhead
            name={t('style.startHead')}
            value={style.startArrowhead}
            onPick={(startArrowhead) => editor.setStyle({ startArrowhead })}
          />
          <Arrowhead
            name={t('style.endHead')}
            value={style.endArrowhead}
            onPick={(endArrowhead) => editor.setStyle({ endArrowhead })}
          />
        </>
      )}
      {panel.text && (
        <>
          <Choices
            name={t('style.font')}
            options={[1, 2, 3] as const}
            value={style.fontFamily}
            label={(option) => t(`style.fonts.${option}`)}
            onPick={(fontFamily) => editor.setStyle({ fontFamily })}
          />
          <FontSize editor={editor} value={style.fontSize} />
          <Choices
            name={t('style.textAlign')}
            options={['left', 'center', 'right'] as const}
            value={style.textAlign}
            label={(option) => t(`style.textAlignTo.${option}`)}
            onPick={(textAlign) => editor.setStyle({ textAlign })}
          />
        </>
      )}
      <Opacity editor={editor} value={style.opacity} />

      {selected > 0 && (
        <>
          <Commands
            name={t('style.layers')}
            items={(['back', 'backward', 'forward', 'front'] as const).map((to) => [
              t(`style.${to}`),
              () => editor.reorder(to),
            ])}
          />
          <Commands
            name={t('style.actions')}
            items={[
              [t('style.duplicate'), () => editor.duplicate()],
              [t('style.delete'), () => editor.deleteSelection()],
              [t(panel.locked ? 'style.unlock' : 'style.lock'), () => editor.toggleLock()],
              [t('style.flipH'), () => editor.flip('horizontal')],
              [t('style.flipV'), () => editor.flip('vertical')],
              ...(links.canGroup ? [[t('menu.group'), () => editor.group()] as const] : []),
              ...(links.canUngroup ? [[t('menu.ungroup'), () => editor.ungroup()] as const] : []),
              ...(links.onLink ? [[t('menu.link'), links.onLink] as const] : []),
            ]}
          />
        </>
      )}
      {selected > 0 && !panel.locked && (
        <label className={styles.group}>
          <span>{t('style.step')}</span>
          <select
            className={styles.select}
            // An empty value shows when the selected elements differ.
            value={panel.step === undefined ? '' : (panel.step ?? 'none')}
            onChange={(event) => {
              const { value } = event.target;
              editor.retag(value === 'none' ? null : value);
            }}
          >
            {panel.step === undefined && <option value="" disabled />}
            <option value="none">{t('style.noStep')}</option>
            {steps.map((step) => (
              <option key={step.id} value={step.id}>
                {step.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected > 1 && (
        <Commands
          name={t('style.align')}
          items={(['left', 'centre', 'right', 'top', 'middle', 'bottom'] as const).map((to) => [
            t(`style.alignTo.${to}`),
            () => editor.align(to),
          ])}
        />
      )}
      {selected > 2 && (
        <Commands
          name={t('style.distribute')}
          items={(['horizontal', 'vertical'] as const).map((axis) => [
            t(`style.distributeBy.${axis}`),
            () => editor.distribute(axis),
          ])}
        />
      )}
    </aside>
  );
}
