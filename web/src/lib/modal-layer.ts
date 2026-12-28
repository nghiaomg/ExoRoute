export interface ModalLayerOptions {
  open: boolean;
  handleDismiss?: boolean;
  syncModal?: boolean;
  appendToBody?: boolean;
}

let scrollLockCount = 0;
let previousBodyOverflow = '';

function lockBodyScroll(): void {
  if (typeof document === 'undefined') return;
  if (scrollLockCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLockCount += 1;
}

function unlockBodyScroll(): void {
  if (typeof document === 'undefined' || scrollLockCount === 0) return;
  scrollLockCount -= 1;
  if (scrollLockCount === 0) {
    document.body.style.overflow = previousBodyOverflow;
    previousBodyOverflow = '';
  }
}

export function modalLayer(node: HTMLDialogElement, options: ModalLayerOptions) {
  let current = options;
  let locked = false;
  const originalParent = node.parentElement;
  const originalNextSibling = node.nextSibling;
  const movedToBody = typeof document !== 'undefined' && options.appendToBody !== false && node.parentElement !== document.body;

  if (movedToBody) {
    document.body.appendChild(node);
  }

  function sync(): void {
    if (current.syncModal === false) {
      if (current.open !== locked) {
        if (current.open) { lockBodyScroll(); locked = true; } else { unlockBodyScroll(); locked = false; }
      }
      return;
    }
    if (current.open) {
      if (!node.open) {
        try {
          node.showModal();
        } catch {
          node.setAttribute('open', '');
        }
      }
      if (!locked) {
        lockBodyScroll();
        locked = true;
      }
      return;
    }
    if (node.open) {
      try {
        node.close();
      } catch {
        node.removeAttribute('open');
      }
    }
    if (locked) {
      unlockBodyScroll();
      locked = false;
    }
  }

  function onClick(event: MouseEvent): void {
    if (!current.handleDismiss || event.target !== node) return;
    if (node.dataset.preventClose === 'true') return;
    if (node.open) node.close();
  }

  function onCancel(event: Event): void {
    if (current.handleDismiss && node.dataset.preventClose === 'true') event.preventDefault();
  }

  node.addEventListener('click', onClick);
  node.addEventListener('cancel', onCancel);
  sync();

  return {
    update(next: ModalLayerOptions) {
      current = next;
      sync();
    },
    destroy() {
      node.removeEventListener('click', onClick);
      node.removeEventListener('cancel', onCancel);
      if (locked) {
        unlockBodyScroll();
        locked = false;
      }
      if (movedToBody && originalParent) {
        const nextSibling = originalNextSibling?.parentNode === originalParent ? originalNextSibling : null;
        originalParent.insertBefore(node, nextSibling);
      } else if (!originalParent) {
        node.remove();
      }
    },
  };
}
