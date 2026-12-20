import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fromDisplayed } from '../../render/darkMode';
import styles from './board.module.css';
import { PALETTE, type Swatch } from './palette';

interface EyeDropperWindow {
  EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> };
}

export function ColourField(
  props: Readonly<{
    name: string;
    value: string | undefined;
    quick: readonly Swatch[];
    onPick: (colour: string) => void;
  }>,
) {
  const { name, value, quick, onPick } = props;
  const { t } = useTranslation();
  const [more, setMore] = useState(false);
  const { EyeDropper } = window as EyeDropperWindow;

  const swatches = (list: readonly Swatch[]) =>
    list.map(({ colour, name: hue }) => (
      <button
        key={colour}
        type="button"
        className={styles.swatch}
        aria-label={t('style.swatch', { name: t(`style.colour.${hue}`), colour })}
        title={colour}
        aria-pressed={value === colour}
        onClick={() => onPick(colour)}
      >
        <span
          className={colour === 'transparent' ? styles.clear : styles.chip}
          style={colour === 'transparent' ? undefined : { backgroundColor: colour }}
        />
      </button>
    ));

  const applyHex = (text: string) => {
    const hex = text.trim().replace(/^#?/, '#').toLowerCase();
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(hex)) onPick(hex);
  };

  const pick = async () => {
    try {
      const { sRGBHex } = await new EyeDropper!().open();
      // In dark mode the screen shows filtered colours; store what would be shown as this one.
      const filter = getComputedStyle(document.documentElement).getPropertyValue('--canvas-filter').trim();
      onPick(filter === 'none' ? sRGBHex : fromDisplayed(sRGBHex));
    } catch {
      // Closed without picking.
    }
  };

  return (
    <fieldset className={styles.group}>
      <legend>{name}</legend>
      <div className={styles.row}>
        {swatches(quick)}
        <button
          type="button"
          className={styles.swatch}
          aria-label={t('style.more')}
          title={t('style.more')}
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          …
        </button>
      </div>
      {more && (
        <>
          <div className={styles.palette}>{swatches(PALETTE)}</div>
          <div className={styles.row}>
            <input
              key={value}
              className={styles.hex}
              aria-label={t('style.hex', { name })}
              defaultValue={value === 'transparent' ? '' : value}
              placeholder="#1e1e1e"
              maxLength={7}
              spellCheck={false}
              onBlur={(event) => {
                if (event.target.value !== event.target.defaultValue) applyHex(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') applyHex(event.currentTarget.value);
              }}
            />
            {EyeDropper && (
              <button type="button" className={styles.small} onClick={() => void pick()}>
                {t('style.pick')}
              </button>
            )}
          </div>
        </>
      )}
    </fieldset>
  );
}
