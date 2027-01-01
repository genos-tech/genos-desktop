/** The app's own pages, served from a scheme of their own rather than straight from disk. */
import { readFile } from "node:fs/promises";
import type { Session } from "electron";

import { fromApp } from "./paths.js";

export const LOCAL_SCHEME = "genos-app";
export const LOCAL_ORIGIN = `${LOCAL_SCHEME}://app`;
export const localUrl = (page: string): string => `${LOCAL_ORIGIN}/${page}`;

const TYPES: Record<string, string> = {
    html: "text/html; charset=utf-8",
    js: "text/javascript; charset=utf-8",
    css: "text/css; charset=utf-8",
    png: "image/png",
};

const csp = (images: string) =>
    `default-src 'none'; script-src 'self'; style-src 'self'; img-src ${images}`;

/** Only these names are served; anything else is not found. */
/** What the Genos window itself may show of the app's own pages. */
export const OFFLINE_FILES = [
    "offline.html",
    "offline.js",
    "update.html",
    "update.js",
    "base.css",
    "pages.css",
    "logo.png",
];
export const LOCAL_FILES = [
    ...OFFLINE_FILES,
    "capture.html",
    "capture.js",
    "capture.css",
    "find.html",
    "find.js",
    "find.css",
    "settings.html",
    "settings.js",
    "screens.css",
    "screens.html",
    "screens.js",
];

export const serveLocalPages = (session: Session, files: readonly string[]): void => {
    session.protocol.handle(LOCAL_SCHEME, async (request) => {
        const url = new URL(request.url);
        const name = url.pathname.slice(1);
        if (url.host !== "app" || !files.includes(name)) return new Response(null, { status: 404 });
        const body = await readFile(fromApp("dist", "renderer", name));
        return new Response(new Uint8Array(body), {
            headers: {
                "content-type": TYPES[name.split(".").pop() ?? ""] ?? "application/octet-stream",
                // The pictures of the screens are handed to their page as data: addresses.
                "content-security-policy": csp(name === "screens.html" ? "'self' data:" : "'self'"),
                "x-content-type-options": "nosniff",
            },
        });
    });
};
