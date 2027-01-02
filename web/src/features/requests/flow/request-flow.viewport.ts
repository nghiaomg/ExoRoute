import { createMemo, createSignal, onCleanup } from 'solid-js';

export const MIN_SCALE = 0.4;
export const MAX_SCALE = 1.8;
const PADDING = 24;
const MIN_FIT_SCALE = 0.55;
const MIN_CANVAS_HEIGHT = 240;
const MAX_CANVAS_HEIGHT = 560;
const MAX_STACKED_CANVAS_HEIGHT = 900;
const STACKED_BELOW_WIDTH = 640;
const DRAG_THRESHOLD = 4;

export interface FlowView {
  x: number;
  y: number;
  scale: number;
}

interface Size {
  width: number;
  height: number;
}

export function isStacked(canvasWidth: number): boolean {
  return canvasWidth > 0 && canvasWidth < STACKED_BELOW_WIDTH;
}

export function fitView(content: Size, canvasWidth: number): FlowView & { canvasHeight: number } {
  const available = Math.max(0, canvasWidth - PADDING * 2);
  const scale = canvasWidth > 0 ? Math.max(MIN_FIT_SCALE, Math.min(1, available / content.width)) : 1;
  const canvasHeight = Math.min(isStacked(canvasWidth) ? MAX_STACKED_CANVAS_HEIGHT : MAX_CANVAS_HEIGHT, Math.max(MIN_CANVAS_HEIGHT, content.height * scale + PADDING * 2));
  return {
    x: Math.max(PADDING, (canvasWidth - content.width * scale) / 2),
    y: Math.max(PADDING, (canvasHeight - content.height * scale) / 2),
    scale,
    canvasHeight,
  };
}

export function zoomAt(view: FlowView, factor: number, pointX: number, pointY: number): FlowView {
  const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, view.scale * factor));
  const ratio = scale / view.scale;
  return { scale, x: pointX - (pointX - view.x) * ratio, y: pointY - (pointY - view.y) * ratio };
}

interface Drag {
  pointerId: number;
  nodeId: string | null;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
}

export function createFlowViewport(content: (stacked: boolean) => Size) {
  const [canvasWidth, setCanvasWidth] = createSignal(0);
  const [manualView, setManualView] = createSignal<FlowView | null>(null);
  const [offsets, setOffsets] = createSignal<Record<string, { x: number; y: number }>>({});
  const stacked = createMemo(() => isStacked(canvasWidth()));
  const fitted = createMemo(() => fitView(content(stacked()), canvasWidth()));
  const view = (): FlowView => manualView() ?? fitted();
  let drag: Drag | null = null;
  let suppressClick = false;

  /** Pans and node offsets belong to one orientation, so crossing the breakpoint drops them. */
  function measure(width: number): void {
    const wasStacked = stacked();
    setCanvasWidth(width);
    if (wasStacked !== stacked()) reset();
  }

  function observe(element: HTMLElement): void {
    measure(element.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure(element.clientWidth));
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  }

  function pointerDown(event: PointerEvent, nodeId: string | null): void {
    if (event.button !== 0) return;
    event.stopPropagation();
    suppressClick = false;
    const origin = nodeId ? offsets()[nodeId] ?? { x: 0, y: 0 } : view();
    drag = { pointerId: event.pointerId, nodeId, startX: event.clientX, startY: event.clientY, originX: origin.x, originY: origin.y, moved: false };
  }

  function pointerMove(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD) return;
    if (!drag.moved) {
      drag.moved = true;
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    }
    if (drag.nodeId) {
      const { nodeId, originX, originY } = drag;
      const scale = view().scale;
      setOffsets((current) => ({ ...current, [nodeId]: { x: originX + deltaX / scale, y: originY + deltaY / scale } }));
    } else {
      setManualView({ scale: view().scale, x: drag.originX + deltaX, y: drag.originY + deltaY });
    }
  }

  function pointerEnd(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.pointerId) return;
    suppressClick = drag.moved;
    drag = null;
  }

  /** True when the click ends a drag and must not select the node. */
  function consumeDragClick(): boolean {
    const dragged = suppressClick;
    suppressClick = false;
    return dragged;
  }

  function zoom(factor: number, pointX = canvasWidth() / 2, pointY = fitted().canvasHeight / 2): void {
    setManualView(zoomAt(view(), factor, pointX, pointY));
  }

  function reset(): void {
    setManualView(null);
    setOffsets({});
  }

  return {
    view, offsets, stacked, observe, pointerDown, pointerMove, pointerEnd, consumeDragClick, zoom, reset,
    canvasHeight: () => fitted().canvasHeight,
  };
}
