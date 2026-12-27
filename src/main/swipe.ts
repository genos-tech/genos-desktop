/**
 * The trackpad swipe between pages, as macOS reports it when "Swipe between pages" uses three
 * fingers (or two or three). `left` is Back: Electron says it for the Mac's positive deltaX,
 * the one WebKit and Firefox go back on. `up` and `down` move nowhere.
 */
import type { MenuActions } from "./menus.js";

export const onSwipe = (direction: string, actions: Pick<MenuActions, "back" | "forward">) => {
    if (direction === "left") actions.back();
    else if (direction === "right") actions.forward();
};
