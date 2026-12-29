/** Rows drawn past each edge of the screen, so a quick scroll does not show a gap. */
const MARGIN = 15;
/** The drawn part moves in steps, so most scroll events draw nothing. */
const STEP = 5;

export const stepAt = (offset: number, rowHeight: number) => Math.max(0, Math.floor(offset / rowHeight / STEP));

/** The rows to draw, `end` excluded. `viewRows` may be more than the list shows, never less. */
export function rowWindow(step: number, viewRows: number, count: number): { start: number; end: number } {
  // After a filter the old position can be past the end. The last screenful is drawn until it scrolls back.
  const first = Math.min(step * STEP, Math.max(0, count - viewRows));
  return { start: Math.max(0, first - MARGIN), end: Math.min(count, first + viewRows + STEP + MARGIN) };
}
