/** Every message that crosses a process boundary. Nothing else is listened to. */

export const Channel = {
    /** Genos page → main: it can (true) or can no longer (false) save a quick capture. */
    siteReady: "site:capture-ready",
    /** Genos page → main: how one save went. */
    siteResult: "site:capture-result",
    /** Main → Genos page: save this. */
    siteCapture: "site:capture",

    /** Genos page → main: it can (true) or can no longer (false) finish a browser sign-in. */
    siteSignInReady: "site:sign-in-ready",
    /** Main → Genos page: a question about a browser sign-in. */
    siteSignInAsk: "site:sign-in-ask",
    /** Genos page → main: its answer. */
    siteSignInAnswer: "site:sign-in-answer",
    /** Genos page → main: a new secret for "Connect Google" or "Connect GitHub". */
    siteConnectBegin: "site:connect-begin",
    /** Genos page → main: open the server's link for that connect in the browser. */
    siteConnectOpen: "site:connect-open",
    siteUnread: "site:unread",
    siteShow: "site:show",

    captureLoad: "capture:load",
    captureDraft: "capture:draft",
    captureSave: "capture:save",
    captureHide: "capture:hide",
    captureOpenGenos: "capture:open-genos",
    captureShown: "capture:shown",
    captureLate: "capture:late",

    settingsGet: "settings:get",
    settingsSetShortcut: "settings:set-shortcut",
    settingsRecording: "settings:recording",
    settingsReset: "settings:reset",
    settingsSetNotifications: "settings:set-notifications",
    settingsSetStartAtLogin: "settings:set-start-at-login",
} as const;

export const CAPTURE_KINDS = ["todo", "note"] as const;
export type CaptureKind = (typeof CAPTURE_KINDS)[number];

export const MAX_CAPTURE_LENGTH = 10_000;

export type Draft = { kind: CaptureKind; text: string };

/** What the Genos page may answer with. */
export const PAGE_FAILURES = ["signed-out", "offline", "limit", "failed"] as const;
export type PageFailure = (typeof PAGE_FAILURES)[number];

export type CaptureFailure =
    | PageFailure
    /** The page has not said it can save: signed out, still loading, or no network. */
    | "not-ready"
    /** No answer in time. It may or may not have been saved. */
    | "unconfirmed"
    | "empty"
    | "too-long"
    | "busy";

export type CaptureResult = { ok: true } | { ok: false; reason: CaptureFailure };

export type CaptureState = { draft: Draft; saving: boolean };

export type ShortcutState = {
    shortcut: string;
    registered: boolean;
    isDefault: boolean;
    isMac: boolean;
};

export type ShortcutChange = ShortcutState & { error?: "invalid" | "taken" };

export type AppSettings = ShortcutState & {
    notifications: boolean;
    /** Null where the app cannot set it. */
    startAtLogin: boolean | null;
};
