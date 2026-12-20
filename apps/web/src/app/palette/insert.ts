import type { Editor } from '../../editor/editor';
import type { SavedTemplate } from '../../files/template';
import { logError } from '../../shared/logger';
import { adoptPictures } from '../board/pictures';

/** Puts a saved template on the board, taking in its pictures first. */
export async function insertSaved(editor: Editor, { clipboard }: SavedTemplate): Promise<void> {
  const refused = (why: string) => logError('template picture refused', new Error(why));
  const renamed = await adoptPictures(editor, clipboard.files, refused);
  editor.insertCluster(clipboard.elements, renamed);
}
