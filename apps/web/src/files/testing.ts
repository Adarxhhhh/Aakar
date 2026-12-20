/** A board with one of everything, made the way the editor makes them. */
import { testEnvironment } from '../engine/testing.ts';
import { createElement, Engine, type Element, type NewElement, type ElementType } from '../engine/index.ts';
import { DEFAULT_APP_STATE, newMeta, type BoardData, type Picture } from './board.ts';
import { sha256 } from './images.ts';

/** The header of a PNG of this size, which is all that is read without decoding it. */
export function png(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

export async function picture(width = 40, height = 30): Promise<Picture> {
  const data = png(width, height);
  return { id: await sha256(data), mimeType: 'image/png', data, width, height, created: 7 };
}

export async function fullBoard(): Promise<BoardData> {
  const env = testEnvironment();
  const engine = new Engine(env);
  const add = <T extends ElementType>(init: NewElement<T>) => {
    const element = createElement(init, env) as Element;
    engine.dispatch({ type: 'addElements', elements: [element] });
    return element.id;
  };
  const words = (text: string) => ({ text, originalText: text });
  add({ type: 'frame', x: -20, y: -60, width: 600, height: 400, name: 'Read path' });
  const a = add({
    type: 'rectangle',
    x: 0,
    y: 0,
    width: 140,
    height: 70,
    customData: { sd: { kind: 'service' } },
  });
  const b = add({ type: 'ellipse', x: 300, y: 0, width: 140, height: 70, link: 'https://example.com/' });
  add({ type: 'text', x: 0, y: 0, containerId: a, textAlign: 'center', ...words('API <script>') });
  const arrow = add({
    type: 'arrow',
    x: 140,
    y: 35,
    width: 160,
    height: 0,
    points: [
      [0, 0],
      [160, 0],
    ],
    startBinding: { elementId: a, focus: 0, gap: 6 },
    endBinding: { elementId: b, focus: 0, gap: 6 },
  });
  add({ type: 'text', x: 0, y: 0, containerId: arrow, ...words('gRPC') });
  add({ type: 'diamond', x: 0, y: 200, width: 80, height: 80, angle: 0.3 });
  add({
    type: 'line',
    x: 100,
    y: 200,
    width: 50,
    height: 50,
    points: [
      [0, 0],
      [50, 50],
    ],
  });
  add({
    type: 'freedraw',
    x: 200,
    y: 200,
    width: 10,
    height: 10,
    points: [
      [0, 0],
      [10, 10],
    ],
    pressures: [0.2, 0.9],
  });
  const file = await picture();
  engine.addFile({ id: file.id, mimeType: file.mimeType, data: file.data, width: 40, height: 30 });
  const image = add({ type: 'image', x: 400, y: 200, width: 40, height: 30, fileId: file.id });
  engine.dispatch({ type: 'group', ids: [a, image], groupId: 'group1' });
  return {
    meta: {
      ...newMeta('URL shortener'),
      problem: { id: 'url-shortener', title: 'URL shortener', summary: '' },
    },
    createdAt: 100,
    updatedAt: 200,
    elements: engine.elements(),
    appState: { ...DEFAULT_APP_STATE, gridSize: 20 },
    files: [file],
    notes: {
      requirements: {
        functional: ['Shorten a link'],
        nonFunctional: [{ text: 'p99 read latency', target: '< 200 ms' }],
        outOfScope: [],
        assumptions: [],
        clarifyingQs: [{ q: 'Do links expire?' }],
      },
    },
  };
}

/** A PNG with nothing but its first and last chunks, for reading and writing the ones between. */
export function emptyPng(): Uint8Array<ArrayBuffer> {
  const end = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
  const head = png(1, 1);
  const bytes = new Uint8Array(head.length + end.length);
  bytes.set(head);
  bytes.set(end, head.length);
  return bytes;
}
