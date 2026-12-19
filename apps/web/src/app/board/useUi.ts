import { useSyncExternalStore } from 'react';
import type { Editor, UiState } from '../../editor/editor';

export const useUi = (editor: Editor): UiState => useSyncExternalStore(editor.subscribe, editor.ui);
