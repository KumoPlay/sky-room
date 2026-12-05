/**
 * The browser's own touch habits get in the way of dragging: scrolling,
 * bouncing, pull-to-refresh, double-tap zoom, pinch-zooming the whole page,
 * text selection, long-press menus and dragging pictures. CSS switches most of
 * them off (see styles.css: touch-action, overscroll-behavior, user-select);
 * these catch what CSS cannot, mainly on iPhone. Copied from Bubble Pop.
 */
export function blockBrowserGestures(): void {
  const stop = (event: Event) => {
    if (event.cancelable) event.preventDefault();
  };
  // No scrolling, bouncing or pull-to-refresh anywhere, except inside sheets that scroll.
  document.addEventListener(
    'touchmove',
    (event) => {
      if (event.target instanceof Element && event.target.closest('.scrolls')) return;
      stop(event);
    },
    { passive: false },
  );
  // iPhone pinch-zoom of the whole page (Safari ignores user-scalable=no).
  for (const name of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(name, stop);
  for (const name of ['dblclick', 'contextmenu', 'selectstart', 'dragstart']) document.addEventListener(name, stop);
  // Pinch-zoom on a computer trackpad arrives as a wheel event with Ctrl held.
  window.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey && !(event.target instanceof Element && event.target.closest('.play-area'))) event.preventDefault();
    },
    { passive: false },
  );
}

/** Stops iPhone's double-tap zoom, magnifier and long-press callout on the play area. Pointer events still arrive. */
export function blockTouchDefaults(el: HTMLElement): () => void {
  const stop = (event: Event) => {
    // Buttons inside the play area (the drawer's tabs) still need their taps.
    if (event.target instanceof Element && event.target.closest('button')) return;
    if (event.cancelable) event.preventDefault();
  };
  el.addEventListener('touchstart', stop, { passive: false });
  return () => el.removeEventListener('touchstart', stop);
}
