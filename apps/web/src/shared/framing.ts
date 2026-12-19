/** Clickjacking guard for hosts that cannot send `frame-ancestors`, such as GitHub Pages. */
export function isFramed(win: { self: unknown; top: unknown }): boolean {
  return win.self !== win.top;
}
