/**
 * The bridge for the Genos page: a few functions, each for one job. They exist only in the top
 * frame of the exact Genos address; the main process checks the sender of every message again.
 */
import { contextBridge, ipcRenderer, webFrame } from "electron";

import { PASSKEYS_SWITCH } from "../shared/passkeys.js";
import { Channel, THEME_MARK } from "../shared/protocol.js";
import {
    WINDOW_STRIP_HEIGHT,
    WINDOW_STRIP_HEIGHT_NAME,
    WINDOW_STRIP_MARK,
    WINDOW_STRIP_SWITCH,
} from "../shared/windowStrip.js";

const PREFIX = "--genos-origin=";
const origin = process.argv.find((arg) => arg.startsWith(PREFIX))?.slice(PREFIX.length);

// The strip with the window buttons: a mark on <html> that the page's style sheet draws it by. It
// is there before the first paint, on every page of this window, the app's own included.
if (process.argv.includes(WINDOW_STRIP_SWITCH) && window.top === window) {
    let hasStrip = true;
    const mark = () => {
        const html = document.documentElement;
        if (!html) return;
        html.toggleAttribute(WINDOW_STRIP_MARK, hasStrip);
        // The buttons keep their size and place when the page is zoomed, so the strip does too.
        const height = `${WINDOW_STRIP_HEIGHT / webFrame.getZoomFactor()}px`;
        if (hasStrip) html.style.setProperty(WINDOW_STRIP_HEIGHT_NAME, height);
        else html.style.removeProperty(WINDOW_STRIP_HEIGHT_NAME);
    };
    const change = (next: unknown) => {
        hasStrip = next === true;
        mark();
    };
    mark();
    // This runs before the page's own <html> has been read.
    const arrival = new MutationObserver(mark);
    arrival.observe(document, { childList: true });
    document.addEventListener("DOMContentLoaded", () => arrival.disconnect(), { once: true });
    // A zoom changes the size of the page.
    window.addEventListener("resize", mark);
    ipcRenderer.on(Channel.windowStrip, (_event, next: unknown) => change(next));
    // A page that opens while the window is in full screen.
    ipcRenderer.invoke(Channel.windowStripAsk).then(change, () => undefined);
}

type Request = { id: string; kind: string; text: string };
type Answer = { ok: boolean; reason?: string };
type Handler = (request: { kind: string; text: string }) => Promise<Answer>;

type Account = { name?: unknown; email?: unknown };
type SignInAnswer = { ok: boolean; reason?: string; account?: Account };
type SignInHandler = (question: Record<string, unknown>) => Promise<SignInAnswer>;
type ConnectRequest = (params: Record<string, unknown>) => Promise<string | null>;

// The theme chosen in Genos, told to the app so that its find bar wears the same one.
if (typeof document !== "undefined" && window.top === window && window.location.origin === origin) {
    document.addEventListener(
        "DOMContentLoaded",
        () => {
            const html = document.documentElement;
            const tell = () => {
                const theme = html.getAttribute(THEME_MARK);
                if (theme) ipcRenderer.send(Channel.siteTheme, theme);
            };
            new MutationObserver(tell).observe(html, { attributeFilter: [THEME_MARK] });
            tell();
        },
        { once: true }
    );
}

/** What each notification does when it is clicked. Old ones only bring the app forward. */
const clicks = new Map<string, () => void>();
const MAX_CLICKS = 100;

/** The page's picture for a notification, as a small PNG, or nothing. */
const picture = async (address: unknown): Promise<string | undefined> => {
    if (typeof address !== "string" || !address) return undefined;
    try {
        const url = new URL(address, window.location.href);
        if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.src = url.href;
        await Promise.race([
            image.decode(),
            new Promise((_resolve, reject) => setTimeout(reject, 1500)),
        ]);
        const side = 128;
        const scale = side / Math.max(image.naturalWidth, image.naturalHeight);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/png");
    } catch {
        return undefined;
    }
};

/** Notifications leave in the order the page raised them, whatever their pictures take. */
let sent: Promise<unknown> = Promise.resolve();

let handler: Handler | null = null;
let signInHandler: SignInHandler | null = null;
/** Opens a path inside the running page; true when it did. */
type OpenHandler = (path: string) => unknown;
let openHandler: OpenHandler | null = null;

if (origin && window.location.origin === origin && window.top === window) {
    ipcRenderer.on(Channel.siteCapture, async (_event, request: Request) => {
        let answer: Answer = { ok: false, reason: "failed" };
        try {
            if (handler) answer = await handler({ kind: request.kind, text: request.text });
        } catch {
            // The default answer stands: the text is kept.
        }
        ipcRenderer.send(Channel.siteResult, {
            id: request.id,
            ok: answer?.ok === true,
            reason: String(answer?.reason ?? ""),
        });
    });

    ipcRenderer.on(Channel.siteOpenAsk, (_event, asked: { id: string; path: string }) => {
        let ok = false;
        try {
            ok = openHandler?.(asked.path) === true;
        } catch {
            // The address is loaded instead.
        }
        ipcRenderer.send(Channel.siteOpenAnswer, { id: asked.id, ok });
    });

    ipcRenderer.on(Channel.siteSignInAsk, async (_event, asked: Record<string, unknown>) => {
        const { id, ...question } = asked;
        let answer: SignInAnswer = { ok: false, reason: "failed" };
        try {
            if (signInHandler) answer = await signInHandler(question);
        } catch {
            // The default answer stands.
        }
        const account = answer?.account;
        ipcRenderer.send(Channel.siteSignInAnswer, {
            id,
            ok: answer?.ok === true,
            reason: String(answer?.reason ?? ""),
            account: account
                ? { name: String(account.name ?? ""), email: String(account.email ?? "") }
                : undefined,
        });
    });

    ipcRenderer.on(Channel.siteNotifyClicked, (_event, id: string) => {
        const clicked = clicks.get(id);
        clicks.delete(id);
        clicked?.();
    });

    contextBridge.exposeInMainWorld("genosDesktop", {
        /** Whether the page's own passkey requests get a sheet here. Not there in an older app. */
        passkeys: process.argv.includes(PASSKEYS_SWITCH),

        /**
         * Raises a notification with the sound the person chose in the app. `tag` replaces an
         * earlier one with the same tag, as in a browser.
         */
        notify(notification: unknown, onClick?: unknown): void {
            const { title, body, tag, icon } = (notification ?? {}) as Record<string, unknown>;
            if (typeof title !== "string") throw new TypeError("notify takes a title");
            if (onClick !== undefined && typeof onClick !== "function") {
                throw new TypeError("notify takes a function for a click");
            }
            const id = typeof tag === "string" && tag ? tag.slice(0, 256) : crypto.randomUUID();
            clicks.delete(id);
            if (onClick) clicks.set(id, onClick as () => void);
            if (clicks.size > MAX_CLICKS) clicks.delete(clicks.keys().next().value!);
            sent = Promise.all([picture(icon), sent]).then(([data]) =>
                ipcRenderer.send(Channel.siteNotify, {
                    id,
                    title,
                    body: typeof body === "string" ? body : "",
                    icon: data,
                })
            );
        },

        /**
         * Say how to open a path of the workspace (a Genos link from another program) without
         * loading the app again. `next` answers true when it opened it; anything else loads the
         * address. Returns a function that takes the handler away again.
         */
        onOpen(next: unknown): () => void {
            if (typeof next !== "function") throw new TypeError("onOpen takes a function");
            const mine = next as OpenHandler;
            openHandler = mine;
            ipcRenderer.send(Channel.siteOpenReady, true);
            return () => {
                if (openHandler !== mine) return;
                openHandler = null;
                ipcRenderer.send(Channel.siteOpenReady, false);
            };
        },

        /**
         * Say how to finish a sign-in that goes through the browser. Returns a function that
         * takes the handler away again.
         */
        onSignIn(next: unknown): () => void {
            if (typeof next !== "function") throw new TypeError("onSignIn takes a function");
            const mine = next as SignInHandler;
            signInHandler = mine;
            ipcRenderer.send(Channel.siteSignInReady, true);
            return () => {
                if (signInHandler !== mine) return;
                signInHandler = null;
                ipcRenderer.send(Channel.siteSignInReady, false);
            };
        },

        /**
         * "Connect Google" or "Connect GitHub" through the browser. `request` gets what the
         * server needs and answers the server's link, or null. "unavailable": no link came.
         * "failed": the app could not open it, and has said so.
         */
        async connectAccount(
            provider: unknown,
            request: unknown
        ): Promise<"opened" | "unavailable" | "failed"> {
            if (provider !== "google" && provider !== "github") {
                throw new TypeError("connectAccount takes google or github");
            }
            if (typeof request !== "function") {
                throw new TypeError("connectAccount takes a function");
            }
            const params = await ipcRenderer.invoke(Channel.siteConnectBegin, provider);
            const url = await (request as ConnectRequest)(params);
            if (typeof url !== "string") return "unavailable";
            const opened = await ipcRenderer.invoke(Channel.siteConnectOpen, url);
            return opened === true ? "opened" : "failed";
        },

        /** The number on the Dock icon: what is unread, as the Genos page counts it. */
        setUnread(count: unknown): void {
            if (!Number.isInteger(count) || (count as number) < 0 || (count as number) > 99_999) {
                throw new TypeError("setUnread takes a whole number");
            }
            ipcRenderer.send(Channel.siteUnread, count);
        },

        /** Brings the window forward, for a notification that was clicked. */
        showWindow(): void {
            ipcRenderer.send(Channel.siteShow);
        },

        /**
         * Say how to save a quick capture. Returns a function that takes the handler away again,
         * for when the person signs out.
         */
        onCapture(next: unknown): () => void {
            if (typeof next !== "function") throw new TypeError("onCapture takes a function");
            const mine = next as Handler;
            handler = mine;
            ipcRenderer.send(Channel.siteReady, true);
            return () => {
                if (handler !== mine) return;
                handler = null;
                ipcRenderer.send(Channel.siteReady, false);
            };
        },
    });
}

// The server is down and answered with its own error page: nothing of it is drawn, while the app
// puts its own page there (src/main/main.ts). Asked here, this is before the first of it is read.
const [arrival] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
if (
    window.top === window &&
    window.location.origin === origin &&
    (arrival?.responseStatus ?? 0) >= 500
) {
    window.stop();
}
