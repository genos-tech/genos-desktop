/**
 * Automatic updates on a Mac (Squirrel.Mac, inside Electron). Only a build made with an update
 * address has them: the release workflow gives one to a build that Apple has signed and
 * notarized, so every other build never looks. Squirrel installs a download only when its
 * signature matches the running app's.
 */

/** A feed on the Genos site, or one on this computer (the update test). Anything else is refused. */
export const isAllowedFeed = (base: string): boolean => {
    let url: URL;
    try {
        url = new URL(base);
    } catch {
        return false;
    }
    if (url.username || url.password || url.search || url.hash) return false;
    return url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "127.0.0.1");
};

export const feedUrl = (base: string, arch: string): string =>
    `${base.replace(/\/+$/, "")}/updates-mac-${arch}.json`;

/** The part of Electron's `autoUpdater` that is used. */
export type Updater = {
    setFeedURL(options: { url: string; serverType: "json" }): void;
    checkForUpdates(): void;
    quitAndInstall(): void;
    on(event: string, listener: (...args: never[]) => void): unknown;
};

export type Message = { message: string; detail?: string };

export const createAutoUpdate = (options: {
    updater: Updater;
    feed: string;
    /** A dialog with OK, for the answer to "Check for Updates…". */
    tell: (message: Message) => void;
    /** "A new version is ready": true for "Restart now". */
    askRestart: (version: string) => Promise<boolean>;
    /** A version is ready: the menus change. */
    changed: () => void;
    /** The app is about to quit for the update: windows must not stay open. */
    beforeRestart: () => void;
    log: (what: string) => void;
}) => {
    const { updater, tell, askRestart, changed, beforeRestart, log } = options;
    let state: "idle" | "checking" | "downloading" | "ready" = "idle";
    let version = "";
    /** The person chose "Check for Updates…" and waits for an answer. */
    let asked = false;

    const restart = () => {
        if (state !== "ready") return;
        beforeRestart();
        updater.quitAndInstall();
    };

    const offer = () =>
        void askRestart(version).then((now) => {
            if (now) restart();
        });

    updater.on("update-available", () => {
        state = "downloading";
        if (asked) {
            tell({
                message: "Genos is downloading a new version.",
                detail: "You can keep working. Genos says when it is ready.",
            });
        }
        asked = false;
    });
    updater.on("update-not-available", () => {
        state = "idle";
        if (asked) tell({ message: "Genos is up to date." });
        asked = false;
    });
    updater.on("update-downloaded", (_event: unknown, _notes: unknown, name: unknown) => {
        state = "ready";
        version = typeof name === "string" ? name : "";
        asked = false;
        log("update-ready");
        changed();
        offer();
    });
    updater.on("error", (error: Error) => {
        log(`update-failed ${error.message}`);
        // A version that is already here stays ready.
        if (state !== "ready") state = "idle";
        if (asked) {
            tell({
                message: "Genos could not get the new version.",
                detail: /read-only volume/i.test(error.message)
                    ? "Move Genos to your Applications folder, open it from there and try again."
                    : "Check your connection and try again.",
            });
        }
        asked = false;
    });

    updater.setFeedURL({ url: options.feed, serverType: "json" });

    return {
        get ready() {
            return state === "ready";
        },
        /** The timer's look, or the person's: only the person's is answered with a dialog. */
        check(byPerson = false): void {
            if (state === "ready") {
                if (byPerson) offer();
                return;
            }
            if (byPerson) {
                if (state === "downloading") {
                    return tell({ message: "Genos is downloading a new version." });
                }
                asked = true;
            }
            if (state !== "idle") return;
            state = "checking";
            updater.checkForUpdates();
        },
        restart,
    };
};

export type AutoUpdate = ReturnType<typeof createAutoUpdate>;
