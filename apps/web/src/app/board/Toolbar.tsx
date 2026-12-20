import { useTranslation } from 'react-i18next';
import type { Editor, UiState } from '../../editor/editor';
import { TOOLS } from '../../editor/tools';
import styles from './board.module.css';
import { Icon } from './icons';

export function Toolbar({ editor, ui }: Readonly<{ editor: Editor; ui: UiState }>) {
  const { t } = useTranslation();
  const hint = (name: string, keys: readonly string[]) =>
    t('tool.title', { name, keys: keys.map((key) => key.toUpperCase()).join(', ') });

  return (
    <div className={styles.toolbar} role="toolbar" aria-label={t('tool.bar')}>
      <button
        type="button"
        className={styles.tool}
        aria-label={t('tool.keep')}
        title={hint(t('tool.keep'), ['q'])}
        aria-pressed={ui.keepTool}
        onClick={() => editor.toggleKeepTool()}
      >
        <Icon name="keep" />
      </button>
      <span className={styles.divider} />
      {TOOLS.map(({ id, keys }) => (
        <button
          key={id}
          type="button"
          className={styles.tool}
          aria-label={t(`tool.${id}`)}
          title={hint(t(`tool.${id}`), keys)}
          aria-pressed={ui.tool === id}
          onClick={() => editor.setTool(id)}
          // A second click keeps the tool for shape after shape.
          onDoubleClick={() => editor.keep(id)}
        >
          <Icon name={id} />
          <span className={styles.key} aria-hidden="true">
            {keys.at(-1)!.toUpperCase()}
          </span>
        </button>
      ))}
    </div>
  );
}
