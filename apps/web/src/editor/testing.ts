/** Drives the editor the way a pointer and keyboard would. At 100% zoom, screen and scene match. */
import { testEnvironment } from '../engine/testing.ts';
import { Engine } from '../engine/index.ts';
import { Editor, type KeyInput, type PointerInput } from './editor.ts';

function codeOf(key: string): string {
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  return /^\d$/.test(key) ? `Digit${key}` : key;
}

export function setup() {
  const env = testEnvironment();
  const editor = new Editor(new Engine(env), env);
  editor.setSize(1000, 700);

  const pointer = (x: number, y: number, extra: Partial<PointerInput> = {}): PointerInput => ({
    x,
    y,
    shift: false,
    alt: false,
    mod: false,
    button: 0,
    ...extra,
  });
  const drag = (from: [number, number], to: [number, number], extra: Partial<PointerInput> = {}) => {
    editor.pointerDown(pointer(...from, extra));
    editor.pointerMove(pointer((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, extra));
    editor.pointerMove(pointer(...to, extra));
    editor.pointerUp(pointer(...to, extra));
  };
  const click = (x: number, y: number, extra: Partial<PointerInput> = {}) => {
    editor.pointerDown(pointer(x, y, extra));
    editor.pointerUp(pointer(x, y, extra));
  };
  const press = (key: string, extra: Partial<KeyInput> = {}) => {
    return editor.keyDown({ key, code: codeOf(key), shift: false, alt: false, mod: false, ...extra });
  };
  /** Draws a shape with a tool and returns it. */
  const draw = (tool: string, from: [number, number], to: [number, number]) => {
    press(tool);
    drag(from, to);
    return editor.engine.elements().at(-1)!;
  };
  const only = () => editor.engine.elements()[0]!;
  return { editor, engine: editor.engine, pointer, drag, click, press, draw, only };
}

/** What a user would call the state of the board: everything but the change counters. */
export const picture = (editor: Editor) =>
  editor.engine.elements().map((element) => ({ ...element, version: 0, versionNonce: 0, updated: 0 }));
