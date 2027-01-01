/** Every message that crosses a process boundary. Nothing else is listened to. */
import type { SoundChoice } from "./sound.js";

export const Channel = {
    /** Genos page → main: it can (true) or can no longer (false) save a quick capture. */
    siteReady: "site:capture-ready",
    /** Genos page → main: how one save went. */
    siteResult: "site:capture-result",
    /** Main → Genos page: save this. */
    siteCapture: "site:capture",

    /** Genos page → main: it can (true) or can no longer (false) open a path without a new load. */
    siteOpenReady: "site:open-ready",
    /** Main → Genos page: open this path of the workspace. */
    siteOpenAsk: "site:open-ask",
    /** Genos page → main: did it? */
    siteOpenAnswer: "site:open-answer",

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
    /** Genos page → main: raise this notification. */
    siteNotify: "site:notify",
    /** Main → Genos page: that notification was clicked. */
    siteNotifyClicked: "site:notify-clicked",

    /** The Genos window's page → main: is the strip with the window buttons there? */
    siteTheme: "site:theme",
    findQuery: "find:query",
    findStep: "find:step",
    findClose: "find:close",
    findShown: "find:shown",
    findCount: "find:count",
    findTheme: "find:theme",
    windowStripAsk: "window:strip-ask",
    /** Main → the Genos window's page: it is there (true), or gone in full screen (false). */
    windowStrip: "window:strip",

    /** The window of screen pictures → main: what are they? */
    screensGet: "screens:get",
    /** The window of screen pictures → main: the number of the clicked one, or null. */
    screensAnswer: "screens:answer",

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
    settingsSetMedia: "settings:set-media",
    settingsSetStartAtLogin: "settings:set-start-at-login",
    settingsSetSound: "settings:set-sound",
    /** Open the system's file dialog; answers the picked file's bytes. */
    settingsChooseSound: "settings:choose-sound",
    /** Keep the converted sound of the picked file. */
    settingsSaveSound: "settings:save-sound",
    settingsSoundData: "settings:sound-data",
    settingsTestSound: "settings:test-sound",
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

/** May the Genos page use the microphone and camera (Windows and Linux)? */
export const MEDIA_ANSWERS = ["ask", "allow", "block"] as const;
export type MediaAnswer = (typeof MEDIA_ANSWERS)[number];
export const isMediaAnswer = (value: unknown): value is MediaAnswer =>
    MEDIA_ANSWERS.includes(value as MediaAnswer);

export type ShortcutState = {
    shortcut: string;
    registered: boolean;
    isDefault: boolean;
    isMac: boolean;
};

export type ShortcutChange = ShortcutState & { error?: "invalid" | "taken" };

export type AppSettings = ShortcutState & {
    notifications: boolean;
    startAtLogin: boolean;
    /** Null where the app cannot choose it (it can on a Mac). */
    sound: SoundState | null;
    /** Null on a Mac, where the system asks and keeps the answer. */
    media: MediaAnswer | null;
};

export type SoundState = {
    choice: SoundChoice;
    /** The file the person chose as their own sound, if they did. */
    ownName: string | null;
    /**
     * Why the chosen own sound does not play, so that the normal one does: the app's file is
     * gone or damaged, or the copy could not be put where the Mac looks for it.
     */
    problem: "missing" | "not-placed" | null;
};

/** A test notification with the computer's normal sound: what came of it. */
export type SoundTest = "shown" | "failed" | "off";

/** The theme a Genos page says it wears, on its <html>. */
export const THEME_MARK = "data-joy-color-scheme";
export type PageTheme = "light" | "dark";
export const isPageTheme = (value: unknown): value is PageTheme =>
    value === "light" || value === "dark";

export type FindCount = { current: number; total: number };
export const MAX_FIND_LENGTH = 500;
