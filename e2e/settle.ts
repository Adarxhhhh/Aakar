import type { Page } from '@playwright/test';

/**
 * Waits for the page's fades and slides to finish, so that a panel or dialog is checked at full strength.
 * A transition that has only just been asked for may not be listed yet, so it waits until a few frames in a
 * row have none running. It gives up after a couple of seconds, since an animation that never reports
 * finishing is not worth a hang.
 */
export const settled = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const until = performance.now() + 2000;
        let quiet = 0;
        const look = () => {
          const running = document
            .getAnimations()
            .some(
              (animation) =>
                animation.effect?.getComputedTiming().iterations !== Infinity &&
                animation.playState !== 'finished',
            );
          quiet = running ? 0 : quiet + 1;
          if (quiet >= 4 || performance.now() > until) resolve();
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }),
  );
