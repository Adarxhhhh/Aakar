/** The tools and their keys (section 4.2). Image opens a file picker rather than staying chosen. */
import { DEFAULT_STYLE, type ElementStyle } from '../engine/index.ts';

export const TOOLS = [
  { id: 'select', keys: ['v', '1'] },
  { id: 'hand', keys: ['h'] },
  { id: 'rectangle', keys: ['r', '2'] },
  { id: 'diamond', keys: ['d', '3'] },
  { id: 'ellipse', keys: ['o', '4'] },
  { id: 'arrow', keys: ['a', '5'] },
  { id: 'line', keys: ['l', '6'] },
  { id: 'freedraw', keys: ['p', '7'] },
  { id: 'text', keys: ['t', '8'] },
  { id: 'image', keys: ['9'] },
  { id: 'eraser', keys: ['e', '0'] },
  { id: 'frame', keys: ['f'] },
  { id: 'laser', keys: ['k'] },
] as const;

export type Tool = (typeof TOOLS)[number]['id'];
export type DrawTool = Exclude<Tool, 'select' | 'hand' | 'image' | 'eraser' | 'laser'>;

const NOT_DRAWING: ReadonlySet<Tool> = new Set(['select', 'hand', 'image', 'eraser', 'laser']);
export const isDrawTool = (tool: Tool): tool is DrawTool => !NOT_DRAWING.has(tool);

/** Section 4.8: rounded corners are the default on rectangles only. */
export const defaultStyles = (): Record<DrawTool, ElementStyle> => ({
  rectangle: { ...DEFAULT_STYLE, roundness: { type: 'adaptive' } },
  diamond: { ...DEFAULT_STYLE },
  ellipse: { ...DEFAULT_STYLE },
  arrow: { ...DEFAULT_STYLE },
  line: { ...DEFAULT_STYLE },
  freedraw: { ...DEFAULT_STYLE },
  text: { ...DEFAULT_STYLE },
  frame: { ...DEFAULT_STYLE },
});
