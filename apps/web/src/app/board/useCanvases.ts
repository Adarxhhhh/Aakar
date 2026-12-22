/** Sizes the two canvases, repaints them when the editor changes, and forwards input to it. */
import { useEffect, type RefObject } from 'react';
import type { Editor, PointerInput } from '../../editor/editor';
import { Pinch } from '../../editor/pinch';
import { framePoints } from '../../editor/handles';
import { corners } from '../../engine';
import { BitmapCache } from '../../render/cache';
import { loadFonts } from '../../render/fonts';
import { ImageStore } from '../../render/images';
import { paintOverlay } from '../../render/overlay';
import { paintScene } from '../../render/scene';
import { STEP_TOKENS } from '../../render/stepColours';

export interface CanvasRefs {
  root: RefObject<HTMLDivElement | null>;
  scene: RefObject<HTMLCanvasElement | null>;
  overlay: RefObject<HTMLCanvasElement | null>;
}

/** WebKit reports a trackpad pinch with its own events instead of Ctrl + wheel. */
interface GestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

export function useCanvases(
  editor: Editor,
  refs: CanvasRefs,
  /** Asks for the context menu at a point on the canvas. */
  openMenu: (x: number, y: number) => void,
): void {
  useEffect(() => {
    const root = refs.root.current;
    const scene = refs.scene.current;
    const overlay = refs.overlay.current;
    const sceneContext = scene?.getContext('2d');
    const overlayContext = overlay?.getContext('2d');
    if (!root || !scene || !overlay || !sceneContext || !overlayContext) return;

    const cache = new BitmapCache();
    let dpr = window.devicePixelRatio || 1;
    let accent = '';
    let stepColours: string[] = [];
    let background = '#f8f4ea';
    let pending = 0;
    let sceneDirty = true;
    let fontsReady = false;
    let stopped = false;
    let dark = false;

    const paint = (now: number) => {
      pending = 0;
      const animating = editor.tick(now);
      const surface = { viewport: editor.viewport, width: editor.width, height: editor.height, dpr };
      overlay.style.cursor = editor.cursor;
      // Nothing is drawn until the fonts are in, so text is never measured in the wrong one.
      if (!fontsReady) return;
      if (sceneDirty) {
        sceneDirty = false;
        const frame = {
          ...surface,
          elements: editor.engine.elements(),
          draft: editor.draft,
          grid: editor.grid,
          editing: editor.editingId,
          background,
          erasing: editor.erasing,
          picture: (id: string) => images.get(id),
          dark,
        };
        if (paintScene(sceneContext, frame, cache)) invalidate(true);
      }
      // While typing, nothing is drawn around the text.
      const typing = editor.editingId !== null;
      // Nor around a new arrow while its component is being chosen.
      const selected = typing || editor.ui().connect ? [] : editor.selectedElements();
      const box = typing ? null : editor.frame();
      const hovered = editor.hover ? editor.engine.get(editor.hover) : undefined;
      const laser = editor.laserTrail();
      const spotlight = editor.spotlight(now);
      paintOverlay(overlayContext, {
        ...surface,
        spotlight,
        marks: editor.stepColours ? stepMarks() : undefined,
        accent,
        selected,
        hover: hovered?.isDeleted ? undefined : hovered,
        outline: box ? framePoints(box, editor.viewport.zoom) : null,
        handles: editor.handles(),
        binding: editor.binding,
        marquee: editor.marquee,
        guides: editor.guides,
        laser,
        pins: editor.pinMarks(),
      });
      if (animating) invalidate(true);
      else if (spotlight.pulsing) invalidate(false);
      // The trail fades by itself, so keep painting until it is gone.
      else if (laser.length) invalidate(false);
    };

    const stepMarks = () =>
      editor.engine.elements().flatMap((element) => {
        const index = editor.stepOrder.indexOf(element.customData?.stepId ?? '');
        // A label belongs to its shape, which has the mark.
        if (index < 0 || editor.engine.containerOf(element)) return [];
        const at = corners(element)[0]!;
        return [{ at, colour: stepColours[index] ?? accent, number: index + 1 }];
      });

    const invalidate = (sceneChanged: boolean) => {
      sceneDirty ||= sceneChanged;
      if (!stopped) pending ||= requestAnimationFrame(paint);
    };

    const images = new ImageStore(
      (id) => editor.engine.file(id),
      () => invalidate(true),
    );

    const resize = () => {
      dpr = window.devicePixelRatio || 1;
      const { width, height } = root.getBoundingClientRect();
      for (const canvas of [scene, overlay]) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      editor.setSize(width, height);
    };

    const readTheme = () => {
      const theme = getComputedStyle(document.documentElement);
      accent = theme.getPropertyValue('--accent').trim();
      stepColours = STEP_TOKENS.map((token) => theme.getPropertyValue(token).trim());
      background = theme.getPropertyValue('--bg').trim();
      dark = theme.getPropertyValue('--canvas-filter').trim() !== 'none';
      invalidate(true);
    };

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const readMotion = () => editor.setReducedMotion(motion.matches);

    const local = (event: { clientX: number; clientY: number }) => {
      const bounds = overlay.getBoundingClientRect();
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };
    const clicked = (event: MouseEvent): PointerInput => ({
      ...local(event),
      shift: event.shiftKey,
      alt: event.altKey,
      mod: event.ctrlKey || event.metaKey,
      button: event.button,
    });
    const input = (event: PointerEvent): PointerInput => ({
      ...clicked(event),
      pressure: event.pressure,
      pen: event.pointerType === 'pen',
    });

    // One pointer at a time: a second finger or a resting palm must not steer the gesture.
    let pointer: number | null = null;
    // Two fingers pan and zoom, and draw nothing.
    const twoFingers = new Pinch();
    const isTouch = (event: PointerEvent) => event.pointerType === 'touch';
    const grab = (event: PointerEvent) => {
      // A pointer that is already gone, as with an event made by a test, cannot be captured, and needs no capture.
      try {
        overlay.setPointerCapture(event.pointerId);
      } catch {
        // Moves are still heard while the finger is over the board.
      }
    };
    const onDown = (event: PointerEvent) => {
      if (isTouch(event) && twoFingers.down(event.pointerId, [local(event).x, local(event).y])) {
        event.preventDefault();
        // What the first finger had begun is taken back, so that a pinch never leaves a mark.
        if (pointer !== null) editor.cancel();
        pointer = null;
        grab(event);
        return;
      }
      // The right button is for the menu.
      if (pointer !== null || event.button === 2) return;
      event.preventDefault();
      // Lets a half-typed field apply itself, and gives the shortcuts back to the board.
      (document.activeElement as HTMLElement | null)?.blur();
      // A pin is something on top of the board, so a press on one does not reach what is under it.
      if (event.button === 0 && editor.pressPin(local(event))) return;
      pointer = event.pointerId;
      grab(event);
      editor.pointerDown(input(event));
    };
    const onMove = (event: PointerEvent) => {
      if (isTouch(event) && twoFingers.blocked) {
        const { x, y } = local(event);
        const change = twoFingers.move(event.pointerId, [x, y]);
        if (change) {
          editor.pan(change.dx, change.dy);
          editor.zoomBy(change.factor, change.at);
        }
        return;
      }
      if (pointer === null || pointer === event.pointerId) editor.pointerMove(input(event));
    };
    const onUp = (event: PointerEvent) => {
      if (isTouch(event)) twoFingers.up(event.pointerId);
      if (pointer !== event.pointerId) return;
      pointer = null;
      editor.pointerUp(input(event));
    };
    const onCancel = (event: PointerEvent) => {
      if (isTouch(event)) twoFingers.up(event.pointerId);
      if (pointer !== event.pointerId) return;
      pointer = null;
      editor.cancel();
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      // Lines and pages become pixels.
      const unit = [1, 16, editor.height][event.deltaMode] ?? 1;
      editor.wheel({
        ...local(event),
        dx: event.deltaX * unit,
        dy: event.deltaY * unit,
        shift: event.shiftKey,
        mod: event.ctrlKey || event.metaKey,
      });
    };
    const onDoubleClick = (event: MouseEvent) => editor.doubleClick(clicked(event));
    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      editor.openContext(clicked(event));
      const { x, y } = local(event);
      openMenu(x, y);
    };
    let pinch = 1;
    const onPinch = (event: Event) => {
      event.preventDefault();
      const { scale, clientX, clientY } = event as GestureEvent;
      if (event.type === 'gesturechange') {
        const { x, y } = local({ clientX, clientY });
        editor.zoomBy(scale / pinch, [x, y]);
      }
      pinch = scale;
    };

    const typingIn = (target: EventTarget | null) =>
      target instanceof Element && target.closest('input, textarea, select, [contenteditable]');
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || typingIn(event.target)) return;
      // Space and Enter on a focused button press that button.
      const onButton = event.target instanceof Element && event.target.closest('button, summary, a');
      if (onButton && (event.key === ' ' || event.key === 'Enter')) return;
      // The menu key, or Shift + F10, opens the menu without a mouse.
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault();
        openMenu(editor.width / 2, editor.height / 2);
        return;
      }
      const used = editor.keyDown({
        key: event.key,
        code: event.code,
        shift: event.shiftKey,
        alt: event.altKey,
        mod: event.ctrlKey || event.metaKey,
      });
      if (used) event.preventDefault();
    };
    const onKeyUp = (event: KeyboardEvent) => editor.keyUp(event);
    const onBlur = () => {
      editor.keyUp({ code: 'Space' });
      twoFingers.reset();
    };

    const unsubscribe = editor.subscribe(invalidate);
    const sizes = new ResizeObserver(resize);
    sizes.observe(root);
    const themes = new MutationObserver(readTheme);
    themes.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', readTheme);
    motion.addEventListener('change', readMotion);
    overlay.addEventListener('pointerdown', onDown);
    overlay.addEventListener('pointermove', onMove);
    overlay.addEventListener('pointerup', onUp);
    overlay.addEventListener('pointercancel', onCancel);
    overlay.addEventListener('dblclick', onDoubleClick);
    overlay.addEventListener('contextmenu', onContextMenu);
    // On the parent, so that scrolling over the text field moves the board too.
    root.addEventListener('wheel', onWheel, { passive: false });
    for (const type of ['gesturestart', 'gesturechange']) root.addEventListener(type, onPinch);
    window.addEventListener('resize', resize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    readMotion();
    resize();
    readTheme();
    // A face that will not load must not leave the board blank, nor leave the failure unhandled (a reload
    // cuts a fetch short, and some browsers then reject it).
    void loadFonts()
      .catch(() => undefined)
      .then(() => {
        fontsReady = true;
        invalidate(true);
      });
    const onFonts = () => {
      cache.clear();
      invalidate(true);
    };
    document.fonts.addEventListener('loadingdone', onFonts);

    return () => {
      stopped = true;
      cancelAnimationFrame(pending);
      unsubscribe();
      sizes.disconnect();
      themes.disconnect();
      scheme.removeEventListener('change', readTheme);
      motion.removeEventListener('change', readMotion);
      document.fonts.removeEventListener('loadingdone', onFonts);
      overlay.removeEventListener('pointerdown', onDown);
      overlay.removeEventListener('pointermove', onMove);
      overlay.removeEventListener('pointerup', onUp);
      overlay.removeEventListener('pointercancel', onCancel);
      overlay.removeEventListener('dblclick', onDoubleClick);
      overlay.removeEventListener('contextmenu', onContextMenu);
      root.removeEventListener('wheel', onWheel);
      for (const type of ['gesturestart', 'gesturechange']) root.removeEventListener(type, onPinch);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [editor, refs.root, refs.scene, refs.overlay, openMenu]);
}
