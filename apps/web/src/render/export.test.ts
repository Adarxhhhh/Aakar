import { describe, expect, it } from 'vitest';
import { exportElements, type Element } from '../engine/index.ts';
import { fullBoard } from '../files/testing.ts';
import { exportBox, PADDING } from './area.ts';
import { toDisplayed } from './darkMode.ts';
import { covers, lettersUsed } from './fontFaces.ts';
import { usableScale } from './picture.ts';
import { drawSvg, escapeXml } from './svg.ts';

const board = await fullBoard();
const only = <T extends Element['type']>(type: T) => board.elements.find((e) => e.type === type)!;
const svg = (elements: readonly Element[] = board.elements, more = {}) =>
  drawSvg(elements, board.files, { background: '#ffffff', dark: false, ...more });

describe('what goes into a picture', () => {
  it('takes everything, or the chosen elements with their labels and frame contents', () => {
    expect(exportElements(board.elements, null)).toEqual(board.elements);
    const rectangle = only('rectangle');
    expect(exportElements(board.elements, [rectangle.id]).map((e) => e.type)).toEqual(['rectangle', 'text']);
  });

  it('takes a frame together with what it holds', () => {
    const { id } = only('frame');
    const framed = board.elements.map((e) => ({ ...e, frameId: e.type === 'rectangle' ? id : null }));
    expect(exportElements(framed, [id]).map((e) => e.type)).toEqual(['frame', 'rectangle', 'text']);
  });

  it('lets go of a frame that is left out, so that nothing is clipped by it', () => {
    const framed = board.elements.map((e) =>
      e.type === 'ellipse' ? { ...e, frameId: only('frame').id } : e,
    );
    const [ellipse] = exportElements(framed, [only('ellipse').id]);
    expect(ellipse!.frameId).toBeNull();
  });

  it('leaves room around the drawing, and counts a frame child only where the frame shows it', () => {
    const frame = { ...only('frame'), x: 0, y: 0, width: 100, height: 100 };
    const child = { ...only('rectangle'), x: 50, y: 50, width: 500, height: 500, frameId: frame.id };
    const box = exportBox([frame, child]);
    expect(box.x + box.width).toBeLessThan(100 + PADDING + 10);
    expect(box.y + box.height).toBeLessThan(100 + PADDING + 10);
    expect(exportBox([])).toEqual({ x: 0, y: 0, width: PADDING * 2, height: PADDING * 2 });
  });

  it('shrinks the scale rather than asking for a canvas no browser would give', () => {
    expect(usableScale(800, 600, 3)).toBe(3);
    const scale = usableScale(20_000, 10_000, 3);
    expect(20_000 * scale * 10_000 * scale).toBeLessThanOrEqual(32_000_001);
    expect(usableScale(100_000, 10, 1) * 100_000).toBeLessThanOrEqual(16_000);
  });
});

describe('an SVG', () => {
  it('writes every word of the board as text, whatever it says', () => {
    const hostile = '</text><script>alert("x")</script>&\u0000';
    const written = svg(
      board.elements.map((e) => {
        if (e.type === 'text') return { ...e, text: hostile, originalText: hostile };
        return e.type === 'frame' ? { ...e, name: hostile } : e;
      }),
    );
    expect(written).not.toContain('<script');
    expect(written).not.toContain('\u0000');
    expect(written).toContain('&lt;/text&gt;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;');
    expect(escapeXml('a\uD800b 🚀')).toBe('ab 🚀');
  });

  it('carries pictures inside itself and points nowhere else', () => {
    const written = svg();
    expect(written).toMatch(/<image [^>]*href="data:image\/png;base64,/);
    expect(written.replace('http://www.w3.org/2000/svg', '')).not.toMatch(/https?:|<a |javascript:/);
  });

  it('keeps a gap in an arrow under its label', () => {
    const written = svg();
    expect(written).toContain(`<mask id="gap-${only('arrow').id}"`);
    expect(written).toContain(`mask="url(#gap-${only('arrow').id})"`);
  });

  it('clips only what sticks out of its frame', () => {
    const frame = { ...only('frame'), x: 0, y: 0, width: 100, height: 100 };
    const inside = { ...only('diamond'), x: 10, y: 10, angle: 0, width: 20, height: 20, frameId: frame.id };
    expect(svg([frame, inside])).not.toContain('clipPath');
    expect(svg([frame, { ...inside, x: 90 }])).toContain(`clip-path="url(#frame-${frame.id})"`);
  });

  it('fills an ellipse solid, though its sketched outline goes round twice', () => {
    const solid = { ...only('ellipse'), backgroundColor: '#a5d8ff', fillStyle: 'solid' as const };
    const filled = /<path [^>]*fill="#a5d8ff"[^>]*>/.exec(svg([solid]))![0];
    // Counting loops in and out would leave the middle empty.
    expect(filled).not.toContain('evenodd');
  });

  it('leaves the background out, or turns the colours for the dark', () => {
    expect(svg(board.elements, { background: null })).not.toContain('fill="#ffffff"');
    const dark = svg(board.elements, { dark: true });
    expect(dark).toContain(`fill="${toDisplayed('#ffffff')}"`);
    expect(dark).toContain(toDisplayed('#1e1e1e'));
  });
});

describe('the faces an SVG carries', () => {
  it('are those its words are written in', () => {
    const used = lettersUsed(board.elements);
    expect([...used.keys()].sort()).toEqual(['Caveat Variable', 'Inter Variable']);
  });

  it('are only the parts that cover those words', () => {
    const letters = new Set(['a'.codePointAt(0)!]);
    expect(covers('U+0000-00FF, U+0131', letters)).toBe(true);
    expect(covers('U+0400-045F', letters)).toBe(false);
    expect(covers('U+6?', letters)).toBe(true);
    expect(covers('', letters)).toBe(true);
  });
});
