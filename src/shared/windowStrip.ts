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

/** Tells the window's preload that this window has the strip. */
export const WINDOW_STRIP_SWITCH = "--genos-window-strip";

/** A button's frame on macOS is 14 px high, with the 12 px circle in its middle. */
const BUTTON_HEIGHT = 14;

export const WINDOW_STRIP_FRAME = {
    titleBarStyle: "hidden",
    trafficLightPosition: { x: 12, y: (WINDOW_STRIP_HEIGHT - BUTTON_HEIGHT) / 2 },
} as const;
