export const DEFAULT_LIST_WIDTH = 460;
export const MIN_LIST_WIDTH = 320;
const MIN_DETAIL_WIDTH = 340;
/** How far an arrow key moves the bar. */
export const KEY_STEP = 24;

/** `total` is 0 until the first layout. */
export const maxListWidth = (total: number) => (total === 0 ? Infinity : Math.max(MIN_LIST_WIDTH, total - MIN_DETAIL_WIDTH));

export const clampListWidth = (width: number, total: number) => Math.round(Math.min(Math.max(width, MIN_LIST_WIDTH), maxListWidth(total)));
