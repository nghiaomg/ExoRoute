interface DismissOptions {
  inside: () => HTMLElement | undefined;
  onOutsideClick: () => void;
  onEscape?: (event: KeyboardEvent) => void;
  /** Handle Escape before the page does, so it closes the menu and not what is behind it. */
  captureEscape?: boolean;
}

/** Calls back when the user clicks outside an open menu or presses Escape. Returns the cleanup. */
export function watchDismiss(options: DismissOptions): () => void {
  const click = (event: MouseEvent) => {
    const element = options.inside();
    if (element && !element.contains(event.target as Node)) options.onOutsideClick();
  };
  const keydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') options.onEscape?.(event);
  };
  const capture = options.captureEscape ?? false;
  document.addEventListener('click', click, true);
  if (options.onEscape) document.addEventListener('keydown', keydown, capture);
  return () => {
    document.removeEventListener('click', click, true);
    document.removeEventListener('keydown', keydown, capture);
  };
}
