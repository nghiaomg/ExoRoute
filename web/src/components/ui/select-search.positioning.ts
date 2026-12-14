/** Panel measurement for SelectSearch: pure bounds math over DOM rects. */
export interface PanelBounds { left: number; top: number; right: number; bottom: number }
export interface PanelPlacement { dropUp: boolean; maxHeight: number; width: number; anchorRight: boolean }
export const PANEL_MAX_HEIGHT = 240;
export const PANEL_MIN_HEIGHT = 140;
export const PANEL_MAX_WIDTH = 520;
export const PANEL_EDGE_MARGIN = 8;
export const PANEL_WIDTH_MARGIN = 12;

export function clippingBoundsFor(anchor: HTMLElement): DOMRect | null {
  if (typeof document === 'undefined') return null;
  let node = anchor.parentElement;
  while (node && node !== document.body) {
    if (node instanceof HTMLDialogElement) return node.getBoundingClientRect();
    if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(node).overflowY)) return node.getBoundingClientRect();
    node = node.parentElement;
  }
  return null;
}

export function measurePanelPlacement(input: HTMLElement, panel: HTMLElement | null, viewport: { width: number; height: number }): PanelPlacement {
  const inputRect = input.getBoundingClientRect();
  const clipper = clippingBoundsFor(input);
  const bounds: PanelBounds = { left: PANEL_EDGE_MARGIN, top: PANEL_EDGE_MARGIN, right: viewport.width - PANEL_EDGE_MARGIN, bottom: viewport.height - PANEL_EDGE_MARGIN };
  const leftBound = Math.max(clipper?.left ?? bounds.left, bounds.left);
  const rightBound = Math.min(clipper?.right ?? bounds.right, bounds.right);
  const topBound = Math.max(clipper?.top ?? bounds.top, bounds.top);
  const bottomBound = Math.min(clipper?.bottom ?? bounds.bottom, bounds.bottom);
  const spaceBelow = bottomBound - inputRect.bottom;
  const spaceAbove = inputRect.top - topBound;
  const dropUp = spaceBelow < 200 && spaceAbove > spaceBelow;
  const maxHeight = Math.max(PANEL_MIN_HEIGHT, Math.min(PANEL_MAX_HEIGHT, Math.max(spaceBelow, spaceAbove) - PANEL_EDGE_MARGIN));
  const widestRow = panel ? Math.max(0, ...Array.from(panel.querySelectorAll('[role="option"]')).map((row) => row.scrollWidth)) : 0;
  const desiredWidth = Math.max(inputRect.width, widestRow + PANEL_WIDTH_MARGIN);
  const roomRight = rightBound - inputRect.left;
  const roomLeft = inputRect.right - leftBound;
  if (roomRight >= desiredWidth || roomRight >= roomLeft) {
    return { dropUp, maxHeight, width: Math.max(inputRect.width, Math.min(PANEL_MAX_WIDTH, desiredWidth, roomRight - PANEL_EDGE_MARGIN)), anchorRight: false };
  }
  return { dropUp, maxHeight, width: Math.max(inputRect.width, Math.min(PANEL_MAX_WIDTH, desiredWidth, roomLeft - PANEL_EDGE_MARGIN)), anchorRight: true };
}
