/** Sizes the two canvases, repaints them when the editor changes, and forwards input to it. */
import { useEffect, type RefObject } from 'react';
import type { Editor, PointerInput } from '../../editor/editor';
import { framePoints, handlesOf } from '../../editor/handles';
import { BitmapCache } from '../../render/cache';
import { paintOverlay } from '../../render/overlay';
import { paintScene } from '../../render/scene';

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

export function useCanvases(editor: Editor, refs: CanvasRefs): void {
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
    let pending = 0;
    let sceneDirty = true;
    let fontsReady = false;
    let stopped = false;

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
        };
        if (paintScene(sceneContext, frame, cache)) invalidate(true);
      }
      const selected = editor.selectedElements();
      const box = editor.frame();
      const hovered = editor.hover ? editor.engine.get(editor.hover) : undefined;
      paintOverlay(overlayContext, {
        ...surface,
        accent,
        selected,
        hover: hovered?.isDeleted ? undefined : hovered,
        outline: box ? framePoints(box) : null,
        handles: box && !editor.busy ? handlesOf(box, editor.viewport.zoom) : [],
        marquee: editor.marquee,
        guides: editor.guides,
      });
      if (animating) invalidate(true);
    };

    const invalidate = (sceneChanged: boolean) => {
      sceneDirty ||= sceneChanged;
      if (!stopped) pending ||= requestAnimationFrame(paint);
    };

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
      accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
      invalidate(false);
    };

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const readMotion = () => editor.setReducedMotion(motion.matches);

    const local = (event: { clientX: number; clientY: number }) => {
      const bounds = overlay.getBoundingClientRect();
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };
    const input = (event: PointerEvent): PointerInput => ({
      ...local(event),
      shift: event.shiftKey,
      alt: event.altKey,
      mod: event.ctrlKey || event.metaKey,
      button: event.button,
      pressure: event.pressure,
      pen: event.pointerType === 'pen',
    });

    // One pointer at a time: a second finger or a resting palm must not steer the gesture.
    let pointer: number | null = null;
    const onDown = (event: PointerEvent) => {
      if (pointer !== null) return;
      event.preventDefault();
      // Lets a half-typed field apply itself, and gives the shortcuts back to the board.
      (document.activeElement as HTMLElement | null)?.blur();
      pointer = event.pointerId;
      overlay.setPointerCapture(event.pointerId);
      editor.pointerDown(input(event));
    };
    const onMove = (event: PointerEvent) => {
      if (pointer === null || pointer === event.pointerId) editor.pointerMove(input(event));
    };
    const onUp = (event: PointerEvent) => {
      if (pointer !== event.pointerId) return;
      pointer = null;
      editor.pointerUp(input(event));
    };
    const onCancel = (event: PointerEvent) => {
      if (pointer !== event.pointerId) return;
      pointer = null;
      editor.cancel();
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      // Lines and pages become pixels.
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? editor.height : 1;
      editor.wheel({
        ...local(event),
        dx: event.deltaX * unit,
        dy: event.deltaY * unit,
        shift: event.shiftKey,
        mod: event.ctrlKey || event.metaKey,
      });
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

    const typing = (target: EventTarget | null) =>
      target instanceof Element && target.closest('input, textarea, select, [contenteditable]');
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || typing(event.target)) return;
      // Space and Enter on a focused button press that button.
      const onButton = event.target instanceof Element && event.target.closest('button, summary, a');
      if (onButton && (event.key === ' ' || event.key === 'Enter')) return;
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
    const onBlur = () => editor.keyUp({ code: 'Space' });

    const unsubscribe = editor.subscribe(invalidate);
    const sizes = new ResizeObserver(resize);
    sizes.observe(root);
    const themes = new MutationObserver(readTheme);
    themes.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    dark.addEventListener('change', readTheme);
    motion.addEventListener('change', readMotion);
    overlay.addEventListener('pointerdown', onDown);
    overlay.addEventListener('pointermove', onMove);
    overlay.addEventListener('pointerup', onUp);
    overlay.addEventListener('pointercancel', onCancel);
    overlay.addEventListener('wheel', onWheel, { passive: false });
    for (const type of ['gesturestart', 'gesturechange']) overlay.addEventListener(type, onPinch);
    window.addEventListener('resize', resize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    readMotion();
    resize();
    readTheme();
    void document.fonts.ready.then(() => {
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
      dark.removeEventListener('change', readTheme);
      motion.removeEventListener('change', readMotion);
      document.fonts.removeEventListener('loadingdone', onFonts);
      overlay.removeEventListener('pointerdown', onDown);
      overlay.removeEventListener('pointermove', onMove);
      overlay.removeEventListener('pointerup', onUp);
      overlay.removeEventListener('pointercancel', onCancel);
      overlay.removeEventListener('wheel', onWheel);
      for (const type of ['gesturestart', 'gesturechange']) overlay.removeEventListener(type, onPinch);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [editor, refs.root, refs.scene, refs.overlay]);
}
