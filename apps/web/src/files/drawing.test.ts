import { describe, expect, it } from 'vitest';
import { readAakar } from './aakar.ts';
import { drawingIn, writeDrawing, type Drawing } from './drawing.ts';
import { addText, SCENE_KEY } from './png.ts';
import { emptyPng, fullBoard } from './testing.ts';

const drawingOf = async (): Promise<Drawing> => {
  const { meta, elements, files, appState } = await fullBoard();
  return { title: meta.title, elements, files, appState };
};

describe('the drawing inside a picture', () => {
  it('holds the shapes and pictures, and none of the notes or the problem', async () => {
    const drawing = await drawingOf();
    const back = await readAakar(writeDrawing(drawing, new Date(5000)), 6000);
    expect(back.elements).toEqual(drawing.elements);
    expect(back.files).toEqual(drawing.files);
    expect(back.meta.title).toBe('URL shortener');
    expect(back.meta.problem).toEqual({ title: '', summary: '' });
    expect(back.notes).toEqual({});
  });

  it('is read out of a PNG that carries one, and out of nothing else', async () => {
    const text = writeDrawing(await drawingOf(), new Date(0));
    const marked = new Blob([addText(emptyPng(), SCENE_KEY, text)]);
    expect(await drawingIn(marked)).toBe(text);
    expect(await drawingIn(new Blob([emptyPng()]))).toBeNull();
    expect(await drawingIn(new Blob([text]))).toBeNull();
  });
});
