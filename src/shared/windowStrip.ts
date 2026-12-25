/**
 * The strip at the top of the Genos window on a Mac, in place of the macOS title bar. The app hides
 * the bar and puts the three window buttons in the strip; the page draws the strip, so that it
 * follows the theme chosen in Genos. The page draws it only when <html> carries the mark: an app
 * with a title bar, and a browser, never set it. The mark is a sign, not a function: a page can do
 * nothing with it.
 *
 * The same mark and height are in genos-frontend (src/index.css) and in src/renderer/pages.css.
 */
export const WINDOW_STRIP_MARK = "data-window-strip";
export const WINDOW_STRIP_HEIGHT = 38;

/** The page's own name for the height. The app sets it, so that a zoomed page keeps the strip's size. */
export const WINDOW_STRIP_HEIGHT_NAME = "--window-strip-h";

/** Tells the window's preload that this window has the strip. */
export const WINDOW_STRIP_SWITCH = "--genos-window-strip";

/** Measured in the pictures of the macOS CI job: a circle is 12 px, drawn 1 px right of and 2 px below
 * the position asked for. */
const CIRCLE = 12;

export const WINDOW_STRIP_FRAME = {
    titleBarStyle: "hidden",
    trafficLightPosition: { x: 13 - 1, y: (WINDOW_STRIP_HEIGHT - CIRCLE) / 2 - 2 },
} as const;
