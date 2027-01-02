export function setPageTitle(title: string): void {
  document.title = `${title} · ExoRoute`;
}

/** Sets a `<meta name>` tag, creating it when the page has none. */
export function setPageMeta(name: string, content: string): void {
  let meta = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = name;
    document.head.appendChild(meta);
  }
  meta.content = content;
}

/** Stops the page behind an overlay from scrolling. Returns the cleanup. */
export function lockPageScroll(): () => void {
  const previous = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  return () => { document.body.style.overflow = previous; };
}

export function watchPageClick(onClick: (event: MouseEvent) => void): () => void {
  window.addEventListener('click', onClick);
  return () => window.removeEventListener('click', onClick);
}
