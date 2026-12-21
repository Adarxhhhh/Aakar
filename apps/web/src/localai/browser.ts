/** The model manager as the page uses it: the real routes, the real storage, and one shared instance. */
import { LocalModelManager, type Capabilities, type Deps } from './manager.ts';
import { serverGenerator } from './routes/server.ts';
import { chromeAvailability, chromeGenerator, openChrome } from './routes/chrome.ts';

const webllm = () => import('./routes/webllm.ts');

const memory: Deps['memory'] = {
  getItem: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key, value) => localStorage.setItem(key, value),
};

async function capabilities(): Promise<Capabilities> {
  const [gpu, chrome] = await Promise.all([webllm().then((one) => one.webgpuUsable()), chromeAvailability()]);
  const memoryGB = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return { webgpu: gpu, chrome, ...(memoryGB === undefined ? {} : { memoryGB }) };
}

export const localModel = new LocalModelManager({
  memory,
  capabilities,
  chromeAvailability,
  loadWebllm: async (model, loading) => (await webllm()).loadWebllm(model, loading),
  openChrome: async (onProgress, signal) => {
    // Making a session is what has Chrome fetch its model; the session is not kept, as each question makes its own.
    (await openChrome('You answer with one JSON object and nothing else.', onProgress, signal)).destroy();
    return chromeGenerator();
  },
  openServer: serverGenerator,
  isDownloaded: async (model) => (await webllm()).isDownloaded(model),
  removeDownloaded: async (model) => (await webllm()).removeDownloaded(model),
  estimate: async () => (await navigator.storage?.estimate?.()) ?? {},
  persist: async () => (await navigator.storage?.persist?.()) ?? false,
  online: () => navigator.onLine,
  now: () => Date.now(),
});
