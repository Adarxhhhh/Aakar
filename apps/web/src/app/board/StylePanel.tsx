import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor, PanelState } from '../../editor/editor';
import styles from './board.module.css';
import { ColourField } from './ColourField';
import { BACKGROUNDS, STROKES } from './palette';

function Choices<T extends string | number>(props: {
  name: string;
  options: readonly T[];
  value: T | undefined;
  label: (option: T) => string;
  onPick: (option: T) => void;
}) {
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

function Commands(props: { name: string; items: readonly (readonly [string, () => void])[] }) {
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

/** Dragging the slider previews; letting go makes it one step to undo. */
function Opacity({ editor, value }: { editor: Editor; value: number | undefined }) {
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

export function StylePanel({ editor, panel }: { editor: Editor; panel: PanelState }) {
  const { t } = useTranslation();
  const { style, selected } = panel;

  return (
    <aside className={styles.panel} aria-label={t('style.label')}>
      <ColourField
        name={t('style.stroke')}
        value={style.strokeColor}
        quick={STROKES}
        onPick={(strokeColor) => editor.setStyle({ strokeColor })}
      />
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
      {panel.edges && (
        <Choices
          name={t('style.edges')}
          options={['sharp', 'round'] as const}
          value={style.edges}
          label={(option) => t(`style.edge.${option}`)}
          onPick={(edges) => editor.setStyle({ edges })}
        />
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
            ]}
          />
        </>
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
