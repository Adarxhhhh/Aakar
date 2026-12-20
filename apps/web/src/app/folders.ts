/** The File System Access API, which only some browsers have. */
import type { Folder, FolderSystem } from '../storage/folder';

/** The parts of the API that TypeScript does not yet describe. */
type Handle = FileSystemDirectoryHandle & {
  queryPermission?: (how: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (how: { mode: 'readwrite' }) => Promise<PermissionState>;
  values(): AsyncIterable<FileSystemHandle>;
};

type Picker = (options: { id: string; mode: 'readwrite' }) => Promise<Handle>;

function folderOf(handle: Handle): Folder {
  const mode = { mode: 'readwrite' } as const;
  return {
    name: handle.name,
    granted: async () => ((await handle.queryPermission?.(mode)) ?? 'granted') === 'granted',
    ask: async () => ((await handle.requestPermission?.(mode)) ?? 'granted') === 'granted',
    async list() {
      const files: File[] = [];
      for await (const entry of handle.values()) {
        // Nothing else in the folder is any business of this app.
        if (entry.kind === 'file' && entry.name.endsWith('.aakar')) {
          files.push(await (entry as FileSystemFileHandle).getFile());
        }
      }
      return files;
    },
    async write(name, text) {
      const file = await handle.getFileHandle(name, { create: true });
      // Nothing changes on disk until the writer is closed.
      const writer = await file.createWritable();
      await writer.write(text);
      await writer.close();
      return (await file.getFile()).lastModified;
    },
    remove: (name) => handle.removeEntry(name),
  };
}

/** Undefined where the browser cannot do this; boards then go in and out as files by hand. */
export function folderSystem(): FolderSystem | undefined {
  const picker = (window as { showDirectoryPicker?: Picker }).showDirectoryPicker;
  if (!picker) return undefined;
  return {
    async pick() {
      try {
        return await picker.call(window, { id: 'aakar', mode: 'readwrite' });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return null;
        throw error;
      }
    },
    open: (handle) => folderOf(handle as Handle),
  };
}
