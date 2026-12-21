/** The local model's own window: opened from the link under a built-in result, the top bar's chip and the command palette. */
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import app from '../App.module.css';
import feedback from '../feedback/feedback.module.css';
import { LocalModelCard } from './LocalModelCard';
import { isReady, useLocalModel } from './useLocalModel';

interface Props {
  onClose: () => void;
  /** Called once, when the model is ready, if the window was opened to get written feedback. */
  onReady?: () => void;
  onCopyPaste?: () => void;
}

export function LocalModelDialog({ onClose, onReady, onCopyPaste }: Readonly<Props>) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const { state } = useLocalModel();
  const asked = useRef(onReady);
  const wasReady = useRef(isReady(state));

  useEffect(() => dialog.current?.showModal(), []);
  // Opened to get feedback and then set up: carry on as soon as the model is there.
  useEffect(() => {
    if (asked.current && !wasReady.current && state.phase === 'ready') {
      const go = asked.current;
      asked.current = undefined;
      go();
    }
  }, [state.phase]);

  return (
    <dialog
      ref={dialog}
      className={`${app.dialog} ${feedback.wideDialog}`}
      aria-labelledby="local-model"
      onClose={onClose}
      // Keys pressed here are not meant for the board behind.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <h2 id="local-model">{t('localModel.title')}</h2>
      <LocalModelCard onClose={() => dialog.current?.close()} onCopyPaste={onCopyPaste} />
    </dialog>
  );
}
