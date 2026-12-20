/** Which step each element was drawn in (section 6.3). */
import { describe, expect, it } from 'vitest';
import { setup } from './testing.ts';

const stepsOf = (base: ReturnType<typeof setup>) =>
  base.engine.elements().map((element) => element.customData?.stepId);

describe('tagging by step', () => {
  it('tags what is added with the step being worked on, and nothing without one', () => {
    const base = setup();
    base.rect(0, 0);
    base.engine.stepId = 'api';
    base.rect(200, 0);
    expect(stepsOf(base)).toEqual([undefined, 'api']);
  });

  it('gives what is drawn inside a frame the step of the frame', () => {
    const base = setup();
    base.engine.stepId = 'deep_dives';
    const frame = base.add({ type: 'frame', x: 0, y: 0, width: 400, height: 300 });
    base.engine.stepId = 'api';
    const inside = base.rect(20, 20);
    expect(base.engine.get(inside.id)).toMatchObject({
      frameId: frame.id,
      customData: { stepId: 'deep_dives' },
    });
  });

  it('retags a selection, or takes its tag away, as one step to undo', () => {
    const base = setup();
    base.engine.stepId = 'api';
    const one = base.rect(0, 0);
    base.engine.dispatch({ type: 'setStep', ids: [one.id], stepId: 'data_flow' });
    expect(stepsOf(base)).toEqual(['data_flow']);
    base.engine.dispatch({ type: 'setStep', ids: [one.id], stepId: null });
    expect(base.engine.get(one.id)!.customData).toBeUndefined();
    base.engine.undo();
    expect(stepsOf(base)).toEqual(['data_flow']);
    base.engine.undo();
    expect(stepsOf(base)).toEqual(['api']);
  });
});
