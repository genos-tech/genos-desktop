/**
 * The Mac app's safer return from the browser (MIP-4061): Apple's own sign-in window, with a return
 * over https that macOS hands only to this app. The window is `src/native/authSession.mm`.
 *
 * It is used when all of these hold, and else the app's own address form as on Windows and Linux:
 * the build is signed for it (it carries a provisioning profile), macOS is 14.4 or later, the server
 * says it takes the https return, and the window has not failed since the app started.
 */
import { createRequire } from "node:module";

import { MAC_RETURN_URI } from "./security.js";

export type NativeAuthSession = {
    available(): boolean;
    start(
        url: string,
        host: string,
        path: string,
        window: Buffer,
        done: (returned: string | null, failure: string) => void
    ): boolean;
    cancel(): void;
};

/** How the window ended: the address it came back with, closed by the person, or not working. */
export type WindowEnd = { url: string } | "cancelled" | "failed";

/** The compiled helper, or null where it cannot be used. */
export const loadAuthSession = (
    file: string,
    log: (what: string) => void
): NativeAuthSession | null => {
    try {
        const session = createRequire(import.meta.url)(file) as NativeAuthSession;
        if (!session.available()) return null;
        log("sign-in-window-ready");
        return session;
    } catch {
        log("sign-in-window-missing");
        return null;
    }
};

export const createMacReturn = (options: {
    session: NativeAuthSession | null;
    /** What the server answers at `/api/v2/oauth/app/return-address/`, field `mac`. */
    fetchAddress: () => Promise<unknown>;
    /** The handle of the window the sign-in window belongs to. */
    anchor: () => Buffer | null;
    ended: (how: WindowEnd) => void;
    log: (what: string) => void;
}) => {
    const { session, fetchAddress, anchor, ended, log } = options;
    /** Once it has failed, the app uses its own address form until it is started again. */
    let broken = false;
    /** Which window's answer still counts. */
    let current = 0;

    return {
        /** The https address to start with, or null. The server only turns it on: it names no address. */
        async address(): Promise<typeof MAC_RETURN_URI | null> {
            if (!session || broken) return null;
            try {
                return (await fetchAddress()) === MAC_RETURN_URI ? MAC_RETURN_URI : null;
            } catch {
                return null;
            }
        },

        /** Opens the sign-in window at `url`. False when it could not. */
        open(url: string): boolean {
            const window = anchor();
            if (!session || broken || !window) return false;
            const mine = ++current;
            const { host, pathname } = new URL(MAC_RETURN_URI);
            const failed = () => {
                broken = true;
                log("sign-in-window-failed");
            };
            try {
                const started = session.start(url, host, pathname, window, (returned, failure) => {
                    if (mine !== current) return;
                    if (returned) return ended({ url: returned });
                    if (failure === "cancelled") return ended("cancelled");
                    failed();
                    ended("failed");
                });
                if (!started) failed();
                return started;
            } catch {
                failed();
                return false;
            }
        },

        close(): void {
            current++;
            session?.cancel();
        },
    };
};

export type MacReturn = ReturnType<typeof createMacReturn>;
