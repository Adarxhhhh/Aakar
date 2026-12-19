import type { Environment } from './random.ts';
import type { ElementOf, ElementStyle, ElementType } from './types.ts';
import { parseElement } from './validate.ts';

/** Section 4.8 defaults. */
export const DEFAULT_STYLE: ElementStyle = {
  strokeColor: '#1e1e1e',
  backgroundColor: 'transparent',
  fillStyle: 'hachure',
  strokeWidth: 2,
  strokeStyle: 'solid',
  roughness: 1,
  opacity: 100,
  roundness: null,
};

function typeDefaults(type: ElementType): object {
  const linear = { points: [[0, 0]] };
  const defaults: Record<ElementType, object> = {
    rectangle: { roundness: { type: 'adaptive' } },
    diamond: {},
    ellipse: {},
    frame: { name: 'Frame' },
    line: { ...linear, polygon: false },
    arrow: {
      ...linear,
      startBinding: null,
      endBinding: null,
      startArrowhead: null,
      endArrowhead: 'arrow',
      elbowed: false,
    },
    freedraw: { ...linear, pressures: [], simulatePressure: true },
    text: {
      text: '',
      originalText: '',
      fontSize: 20,
      fontFamily: 1,
      textAlign: 'left',
      verticalAlign: 'top',
      containerId: null,
      lineHeight: 1.25,
      autoResize: true,
    },
    image: { scale: [1, 1] },
  };
  return defaults[type];
}

export type NewElement<T extends ElementType> = Partial<ElementOf<T>> & { type: T; x: number; y: number };

/** Builds a complete, validated element. `index` is set properly when it joins a scene. */
export function createElement<T extends ElementType>(init: NewElement<T>, env: Environment): ElementOf<T> {
  return parseElement({
    ...DEFAULT_STYLE,
    width: 0,
    height: 0,
    angle: 0,
    ...typeDefaults(init.type),
    id: env.id(),
    seed: env.randomInt(),
    version: 1,
    versionNonce: env.randomInt(),
    updated: env.now(),
    index: 'a0',
    isDeleted: false,
    locked: false,
    groupIds: [],
    frameId: null,
    boundElements: null,
    link: null,
    ...init,
  }) as unknown as ElementOf<T>;
}
