import { useEffect, useLayoutEffect, useReducer, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import type { TextBox } from '../../editor/textBox';
import { LIMITS } from '../../engine';
import { FONTS } from '../../render/fonts';
import styles from './board.module.css';

/**
 * A plain text field laid over the canvas. The browser owns its value while typing, so input methods
 * for any language compose as usual.
 */
function Field({ editor, box }: Readonly<{ editor: Editor; box: TextBox }>) {
  const { t } = useTranslation();
  const field = useRef<HTMLTextAreaElement>(null);
  const replace = useRef(box.replace);

  useLayoutEffect(() => {
    const node = field.current!;
    node.focus({ preventScroll: true });
    if (replace.current) node.select();
    else node.setSelectionRange(node.value.length, node.value.length);
  }, []);

  return (
    <textarea
      ref={field}
      className={styles.textField}
      data-bare
      aria-label={t('board.text')}
      defaultValue={box.value}
      spellCheck={false}
      maxLength={LIMITS.text}
      style={{
        left: box.x,
        top: box.y,
        width: box.width,
        height: box.height,
        transform: `translate(-50%, -50%) rotate(${box.angle}rad) scale(${box.zoom})`,
        fontFamily: FONTS[box.fontFamily],
        fontSize: box.fontSize,
        lineHeight: box.lineHeight,
        textAlign: box.align,
        color: box.colour,
        opacity: box.opacity,
        whiteSpace: box.wrap ? 'pre-wrap' : 'pre',
      }}
      onInput={(event) => editor.typeText(event.currentTarget.value)}
      // Only the field being typed in may end the session, not one that is on its way out.
      onBlur={() => editor.editingId === box.id && editor.finishText()}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        const commit = event.key === 'Enter' && (event.ctrlKey || event.metaKey || Boolean(box.singleLine));
        if (event.key !== 'Escape' && !commit) return;
        event.preventDefault();
        event.stopPropagation();
        editor.finishText();
      }}
    />
  );
}

export function TextEditor({ editor }: Readonly<{ editor: Editor }>) {
  // The field follows every pan, zoom and keystroke.
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  useEffect(() => editor.subscribe(refresh), [editor]);
  const box = editor.textEdit();
  return box && <Field key={box.id} editor={editor} box={box} />;
}
