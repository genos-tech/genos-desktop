/**
 * Find on the page, as in a browser: a small bar over the Genos window, in a view of its own, so
 * that its own text is never one of the matches.
 */
import type { BrowserWindow, WebContentsView } from "electron";

import { Channel, type FindCount, type PageTheme } from "../shared/protocol.js";

const WIDTH = 360;
const HEIGHT = 46;
const MARGIN = 8;

export const createFindBar = (
    window: BrowserWindow,
    options: {
        /** Makes the bar's view, its page loading. */
        view: () => WebContentsView;
        /** The height of what the bar must stay below. */
        top: () => number;
        /** The theme of the page under the bar, or null to follow the computer. */
        theme: () => PageTheme | null;
    }
) => {
    const page = window.webContents;
    let view: WebContentsView | null = null;
    let shown = false;
    let text = "";
    /** True once the page has a search to move on in. */
    let searching = false;
    let request = 0;

    const send = (channel: string, value: unknown) => view?.webContents.send(channel, value);

    const place = () => {
        if (!shown || !view) return;
        const [width] = window.getContentSize();
        const barWidth = Math.min(WIDTH, width! - 2 * MARGIN);
        view.setBounds({
            x: width! - barWidth - MARGIN,
            y: options.top() + MARGIN,
            width: barWidth,
            height: HEIGHT,
        });
    };

    const stop = () => {
        searching = false;
        request = 0;
        if (!page.isDestroyed()) page.stopFindInPage("clearSelection");
    };

    const close = () => {
        if (!shown || !view) return;
        shown = false;
        stop();
        const hadKeys = view.webContents.isFocused();
        view.setVisible(false);
        send(Channel.findCount, null);
        if (hadKeys) page.focus();
    };

    const open = () => {
        if (!view) {
            view = options.view();
            view.setBorderRadius(10);
            window.contentView.addChildView(view);
        }
        shown = true;
        view.setVisible(true);
        place();
        const contents = view.webContents;
        const present = () => {
            if (!shown) return;
            contents.focus();
            contents.send(Channel.findShown, options.theme());
        };
        if (contents.isLoading()) contents.once("did-stop-loading", present);
        else present();
    };

    page.on("found-in-page", (_event, result) => {
        if (result.requestId !== request || !result.finalUpdate) return;
        const count: FindCount = { current: result.activeMatchOrdinal, total: result.matches };
        send(Channel.findCount, count);
    });
    // Escape in the page closes the bar too; the page still gets the key.
    page.on("before-input-event", (_event, input) => {
        if (input.type === "keyDown" && input.key === "Escape" && !input.isComposing) close();
    });
    window.on("resize", place);
    window.on("hide", close);

    return {
        open,
        close,
        contents: () => view?.webContents ?? null,
        /** At a sign-out: what was looked for goes with the person who typed it. */
        forget(): void {
            close();
            text = "";
            if (!view) return;
            window.contentView.removeChildView(view);
            view.webContents.close();
            view = null;
        },
        /** What is typed in the bar. */
        search(query: string): void {
            if (!shown) return;
            text = query;
            if (!text) {
                stop();
                return send(Channel.findCount, null);
            }
            searching = true;
            // `findNext` is Electron's name for "this is a new search".
            request = page.findInPage(text, { findNext: true });
        },
        /** The next or the previous match. With the bar closed, it opens it. */
        step(forward: boolean): void {
            if (!shown) return open();
            if (!text) return;
            request = page.findInPage(text, { forward, findNext: !searching });
            searching = true;
        },
        theme: () => send(Channel.findTheme, options.theme()),
    };
};
