import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import {
    app,
    autoUpdater,
    BrowserWindow,
    desktopCapturer,
    dialog,
    globalShortcut,
    ipcMain,
    Menu,
    MenuItem,
    nativeImage,
    nativeTheme,
    net,
    Notification,
    protocol,
    screen,
    session,
    shell,
    Tray,
    WebContentsView,
    type IpcMainEvent,
    type IpcMainInvokeEvent,
    type WebContents,
} from "electron";

import { DEFAULT_SHORTCUT } from "../shared/accelerator.js";
import {
    Channel,
    isMediaAnswer,
    type AppSettings,
    type CaptureState,
    isPageTheme,
    MAX_FIND_LENGTH,
    type PageTheme,
    type ShortcutState,
    type SoundState,
    type SoundTest,
} from "../shared/protocol.js";
import { PASSKEYS_SWITCH } from "../shared/passkeys.js";
import {
    WINDOW_STRIP_FRAME,
    WINDOW_STRIP_HEIGHT,
    WINDOW_STRIP_SWITCH,
} from "../shared/windowStrip.js";
import {
    isSoundChoice,
    MAX_SOUND_SOURCE_BYTES,
    SOUND_SOURCE_EXTENSIONS,
    type PickedSound,
} from "../shared/sound.js";
import { createAppSignIn } from "./appSignIn.js";
import { createAutoUpdate, feedUrl, isAllowedFeed, type AutoUpdate } from "./autoUpdate.js";
import { autostartFile, createAutostart } from "./autostart.js";
import { countBadge, withDot, type Bitmap } from "./badge.js";
import { createCapture } from "./capture.js";
import { addContextMenu } from "./contextMenu.js";
import { createFindBar } from "./findBar.js";
import {
    LOCAL_FILES,
    LOCAL_ORIGIN,
    LOCAL_SCHEME,
    localUrl,
    OFFLINE_FILES,
    serveLocalPages,
} from "./localPages.js";
import { createMacReturn, loadAuthSession } from "./macReturn.js";
import { createMediaAccess } from "./mediaAccess.js";
import { appMenu, findItems, trayMenu, type MenuActions } from "./menus.js";
import { onSwipe } from "./swipe.js";
import { createNotifier } from "./notifier.js";
import { canUsePasskeys } from "./passkeys.js";
import { fromApp } from "./paths.js";
import {
    HIDDEN_SWITCH,
    linkIn,
    loginItem,
    squirrelEvent,
    squirrelShortcutArgs,
    squirrelUpdater,
    type SquirrelEvent,
} from "./platform.js";
import { createPageRequests } from "./pageRequests.js";
import { windowPreferences } from "./preferences.js";
import {
    classifyNavigation,
    createRateLimit,
    FORBIDDEN_SWITCHES,
    APP_SCHEME,
    isAllowedPermission,
    isGenosUrl,
    parseGenosLink,
    isConnectProvider,
    isSafeExternalUrl,
    isSignOut,
    sessionOwner,
    isTrustedSender,
    resolveApiOrigin,
    resolveOrigin,
    MAC_RETURN_URI,
} from "./security.js";
import { retryFailedLoads } from "./retryLoad.js";
import { createScreenPicker } from "./screenPicker.js";
import { createScreenShare } from "./screenShare.js";
import { createShortcut } from "./shortcut.js";
import { createSignInController, type Notice, type SignInQuestion } from "./signInController.js";
import { createSounds } from "./sounds.js";
import { createStore } from "./store.js";
import { createUpdateCheck, VERSIONS_PATH } from "./update.js";
import {
    parseDraft,
    parsePageResult,
    parseCount,
    parseNotification,
    parseSignInAnswer,
    type PageResult,
    type SignInAnswer,
} from "./validate.js";

const SITE_PARTITION = "persist:genos";
const LOCAL_PARTITION = "genos-local";
const REVEAL_AFTER_MS = 4000;
/** A page that has not opened a link by then gets its address loaded instead. */
const OPEN_TIMEOUT_MS = 3000;
/** What the no-network page asks for; the address to go back to is kept here, not in the page. */
const RETRY_URL = localUrl("retry");
const CHECK_UPDATE_URL = localUrl("check-update");
const GET_UPDATE_URL = localUrl("get-update");
const UPDATE_CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
/** Long enough for Windows to have made the taskbar button of a window that just showed. */
const TASKBAR_BUTTON_MS = 1000;

const isMac = process.platform === "darwin";

/** True for an app put there by the Windows installer. */
const installedOnWindows = () =>
    process.platform === "win32" && existsSync(squirrelUpdater(process.execPath));

/** Plain lines for a person or a build check to read. Never an address: it may carry a secret. */
const log = (what: string) => console.log(`genos-desktop: ${what}`);

/** Set when the app is built (scripts/build.mjs): empty in every build that cannot update itself. */
declare const __GENOS_UPDATE_FEED__: string;
/** True in a build signed with a provisioning profile, which the https return and passkeys need. */
declare const __GENOS_MAC_RETURN__: boolean;

/** Late enough that the app has started, and that a test run of the app has ended. */
const FIRST_AUTO_UPDATE_MS = 60_000;

const start = (): void => {
    const origin = resolveOrigin(app.isPackaged, process.env.GENOS_DESKTOP_URL);
    const apiOrigin = resolveApiOrigin(app.isPackaged, process.env.GENOS_DESKTOP_API_URL, origin);
    const home = `${origin}/workspace`;
    const store = createStore(app.getPath("userData"));
    const mayOpenExternal = createRateLimit(5, 10_000);

    const passkeys = canUsePasskeys({
        platform: process.platform,
        isPackaged: app.isPackaged,
        hasProfile: __GENOS_MAC_RETURN__,
        systemVersion: process.getSystemVersion(),
    });
    if (passkeys) app.configureWebAuthn({ platformPasskeys: true });

    let siteWindow: BrowserWindow | null = null;
    let captureWindow: BrowserWindow | null = null;
    let settingsWindow: BrowserWindow | null = null;
    let findBar: ReturnType<typeof createFindBar> | null = null;
    /** The theme chosen in Genos, which the computer's may differ from. */
    let siteTheme: PageTheme | null = null;
    let tray: Tray | null = null;
    let pageReady = false;
    let signInReady = false;
    let openReady = false;
    let quitting = false;
    let notifications = store.settings().notifications;
    // Started by the computer at login: the app waits in the menu bar, its page loaded.
    let startQuietly = false;
    let signInNoticeOpen = false;
    let retryingOffline = false;
    let offlineTarget = home;

    const openExternal = (url: string) => {
        if (isSafeExternalUrl(url) && mayOpenExternal()) void shell.openExternal(url);
    };

    // ---------------------------------------------------------------- the Genos window

    /** Every load of a Genos page goes through here: an app that is too old gets none. */
    const loadSite = (window: BrowserWindow | null, url: string) =>
        void window?.loadURL(update.outdated ? localUrl("update.html") : url);

    const showSite = () => {
        const window = siteWindow ?? createSiteWindow();
        if (window.isMinimized()) window.restore();
        window.show();
        window.focus();
    };

    const signInNotice = () => {
        if (signInNoticeOpen || !siteWindow) return;
        signInNoticeOpen = true;
        void dialog
            .showMessageBox(siteWindow, {
                type: "info",
                message: "Google, GitHub and Apple sign-in are coming to the desktop app.",
                detail: "For now, use your email and password here. To connect Google or GitHub, use Genos in your browser.",
                buttons: ["OK"],
            })
            .finally(() => (signInNoticeOpen = false));
    };

    // ---------------------------------------------------------------- sign-in through the browser

    const signInPage = createPageRequests<SignInQuestion, SignInAnswer>({
        send: (question) => {
            const contents = siteWindow?.webContents;
            if (!contents || !signInReady || !isGenosUrl(contents.getURL(), origin)) return false;
            contents.send(Channel.siteSignInAsk, question);
            return true;
        },
    });

    const notify = async ({ message, detail, buttons = ["OK"], signal }: Notice) => {
        if (!siteWindow) return 0;
        const { response } = await dialog.showMessageBox(siteWindow, {
            type: "info",
            message,
            detail,
            buttons,
            defaultId: 0,
            cancelId: 0,
            signal,
        });
        return response;
    };

    const macReturn = createMacReturn({
        session:
            isMac && app.isPackaged && __GENOS_MAC_RETURN__
                ? loadAuthSession(join(app.getAppPath(), "dist/native/auth-session.node"), log)
                : null,
        fetchAddress: async () => {
            const response = await net.fetch(`${apiOrigin}/api/v2/oauth/app/return-address/`, {
                credentials: "omit",
                signal: AbortSignal.timeout(5000),
            });
            return response.ok ? ((await response.json()) as { mac?: unknown }).mac : null;
        },
        anchor: () => (siteWindow ? siteWindow.getNativeWindowHandle() : null),
        ended: (how) => void signIn.windowEnded(how),
        log,
    });

    const signIn = createSignInController({
        apiOrigin,
        macReturn,
        flow: createAppSignIn({
            apiOrigin,
            open: (url, redirectUri) => {
                if (!isSafeExternalUrl(url) || !mayOpenExternal()) return false;
                if (redirectUri === MAC_RETURN_URI) return macReturn.open(url);
                macReturn.close();
                void shell.openExternal(url);
                return true;
            },
        }),
        ask: (question, timeoutMs) => signInPage.ask(question, timeoutMs),
        notify,
        unavailable: signInNotice,
        load: (path) => loadSite(siteWindow, `${origin}${path}`),
        show: () => showSite(),
        currentPath: () => {
            const address = siteWindow?.webContents.getURL() ?? "";
            if (!isGenosUrl(address, origin)) return null;
            const { pathname, search } = new URL(address);
            return /^\/workspace(\/|$)/.test(pathname) ? pathname + search : null;
        },
    });

    // ---------------------------------------------------------------- automatic updates

    let autoUpdate: AutoUpdate | null = null;

    /** A dialog over the window when the person can see it, else when they next open it. */
    const whenSeen = (window: BrowserWindow, show: () => void) => {
        if (window.isVisible()) show();
        else window.once("show", show);
    };

    const startAutoUpdate = () => {
        if (!isMac || !app.isPackaged || !isAllowedFeed(__GENOS_UPDATE_FEED__)) return;
        autoUpdate = createAutoUpdate({
            updater: autoUpdater,
            feed: feedUrl(__GENOS_UPDATE_FEED__, process.arch),
            log,
            tell: (message) => void notify(message),
            askRestart: (version) =>
                new Promise((resolve) => {
                    const window = siteWindow;
                    if (!window) return resolve(false);
                    whenSeen(window, () => {
                        void notify({
                            message: `${version || "A new version of Genos"} is ready.`,
                            detail: "It is installed when you restart Genos.",
                            buttons: ["Later", "Restart now"],
                        }).then((button) => resolve(button === 1));
                    });
                }),
            changed: () => {
                refreshMenu();
                refreshTray();
            },
            beforeRestart: () => (quitting = true),
        });
        // Squirrel closes the windows before the app is told to quit: they must let it.
        autoUpdater.on("before-quit-for-update", () => (quitting = true));
        setTimeout(() => autoUpdate?.check(), FIRST_AUTO_UPDATE_MS);
        setInterval(() => autoUpdate?.check(), UPDATE_CHECK_EVERY_MS);
    };

    /**
     * macOS lets the app replace itself only from a folder it may write to, not from the disk
     * image or from where a download was unpacked. Asked once, by a build that can update itself.
     */
    const offerToMove = (window: BrowserWindow) => {
        if (!autoUpdate || app.isInApplicationsFolder() || store.settings().askedToMove) return;
        whenSeen(window, () => {
            store.saveSettings({ askedToMove: true });
            void notify({
                message: "Move Genos to your Applications folder?",
                detail: "Genos can update itself only from there.",
                buttons: ["Not now", "Move to Applications"],
            }).then((button) => {
                if (button !== 1) return;
                try {
                    quitting = true;
                    if (!app.moveToApplicationsFolder()) quitting = false;
                } catch (error) {
                    quitting = false;
                    log(`move-failed ${(error as Error).message}`);
                    void notify({
                        message: "Genos could not move itself.",
                        detail: "Quit Genos and drag it into your Applications folder.",
                    });
                }
            });
        });
    };

    const menuUpdate = () => (autoUpdate ? { ready: autoUpdate.ready } : null);

    // ---------------------------------------------------------------- the lowest version

    const update = createUpdateCheck({
        version: app.getVersion(),
        ask: async () => {
            const answer = await net.fetch(`${apiOrigin}${VERSIONS_PATH}`, {
                credentials: "omit",
                redirect: "error",
                signal: AbortSignal.timeout(10_000),
            });
            if (!answer.ok) throw new Error("No list");
            return answer.json();
        },
        changed: (outdated) => {
            log(outdated ? "outdated" : "current");
            // A quick capture that is open has nothing to save into; its text is kept.
            if (outdated) captureWindow?.hide();
            if (outdated) autoUpdate?.check();
            loadSite(siteWindow, home);
        },
    });

    // ---------------------------------------------------------------- links into Genos

    /** A link that started the app, kept until its window can show it. */
    let firstPage: string | null = null;

    const openRequests = createPageRequests<{ path: string }, PageResult>({
        send: (request) => {
            const contents = siteWindow?.webContents;
            if (!contents || !openReady || !isGenosUrl(contents.getURL(), origin)) return false;
            contents.send(Channel.siteOpenAsk, request);
            return true;
        },
    });

    /**
     * The running page opens it, so nothing is loaded again and unsent text stays. A page that
     * cannot (not signed in, not loaded, older than this, no network) gets the address loaded.
     */
    const showPath = async (path: string) => {
        const answer = await openRequests.ask({ path }, OPEN_TIMEOUT_MS);
        if (!answer?.ok) loadSite(siteWindow, `${origin}${path}`);
    };

    const openPage = (path: string) => {
        if (update.outdated) return showSite();
        if (!app.isReady()) {
            firstPage = path;
            return;
        }
        const wasClosed = !siteWindow;
        if (wasClosed) firstPage = path;
        showSite();
        // A window that was closed loads the page as it is made.
        if (!wasClosed) void showPath(path);
    };

    /** An address of the app's own scheme, from the computer. */
    const openAppAddress = (url: string) => {
        log("app-address");
        const path = parseGenosLink(url, origin);
        if (path) openPage(path);
        else void signIn.returned(url);
    };

    const createSiteWindow = (): BrowserWindow => {
        const bounds = store.settings().bounds ?? { width: 1280, height: 820 };
        const window = new BrowserWindow({
            ...bounds,
            minWidth: 420,
            minHeight: 500,
            show: false,
            // A window that waits unseen must tell its page it is hidden. The page shows its messages
            // inside itself only while the window is visible and active; otherwise it raises
            // notifications.
            paintWhenInitiallyHidden: !startQuietly,
            title: "Genos",
            backgroundColor: nativeTheme.shouldUseDarkColors ? "#17161c" : "#ffffff",
            // Linux takes the picture for the window and the taskbar from the window itself.
            ...(process.platform === "linux" ? { icon: fromApp("assets", "logo.png") } : {}),
            // On a Mac the page draws the top of the window, with the window buttons in it.
            ...(isMac ? WINDOW_STRIP_FRAME : {}),
            webPreferences: windowPreferences({
                preload: fromApp("dist", "preload", "site.cjs"),
                partition: SITE_PARTITION,
                isPackaged: app.isPackaged,
                args: [
                    `--genos-origin=${origin}`,
                    ...(isMac ? [WINDOW_STRIP_SWITCH] : []),
                    ...(passkeys ? [PASSKEYS_SWITCH] : []),
                ],
            }),
        });
        siteWindow = window;
        const contents = window.webContents;
        findBar = createFindBar(window, {
            view: createFindView,
            top: () => (isMac && !window.isFullScreen() ? WINDOW_STRIP_HEIGHT : 0),
            theme: () => siteTheme,
        });

        if (isMac) {
            // Full screen has no window buttons, so no strip either.
            const tellStrip = () => {
                if (!window.isDestroyed()) {
                    contents.send(Channel.windowStrip, !window.isFullScreen());
                }
            };
            window.on("enter-full-screen", tellStrip);
            window.on("leave-full-screen", tellStrip);
        }

        // Shown when the page has drawn, or after a few seconds: on a very slow network an app
        // with no window would look as if it never opened.
        let revealed = false;
        const reveal = () => {
            if (revealed || window.isDestroyed()) return;
            revealed = true;
            if (startQuietly) return void (startQuietly = false);
            window.show();
            log("window-shown");
        };
        window.once("ready-to-show", reveal);
        setTimeout(reveal, REVEAL_AFTER_MS);
        window.on("close", (event) => {
            store.saveSettings({ bounds: window.getNormalBounds() });
            if (quitting) return;
            // Closing the window leaves the app running in the menu bar.
            event.preventDefault();
            // Closed before its first showing: it must not appear by itself later.
            revealed = true;
            if (window.isFullScreen()) {
                window.once("leave-full-screen", () => window.hide());
                window.setFullScreen(false);
            } else {
                window.hide();
            }
        });
        window.on("closed", () => {
            siteWindow = null;
            findBar = null;
        });
        // Only a Mac sends this: the trackpad's swipe between pages.
        window.on("swipe", (_event, direction) => onSwipe(direction, actions));
        // A closed window loses its taskbar button, and Windows makes the new one a moment after
        // the window shows: the number is put there now, and once more when the button is there.
        window.on("show", () => {
            if (!unread) return;
            markTaskbar();
            setTimeout(markTaskbar, TASKBAR_BUTTON_MS);
        });

        const pageGone = () => {
            pageReady = false;
            capture.pageLost();
            signInReady = false;
            signInPage.lost();
            openReady = false;
            openRequests.lost();
            // What was found went with the page.
            findBar?.close();
            siteTheme = null;
            // The page that asked to share the screen is gone, and its question with it.
            screenPicker.answer(null);
            // The new page puts its own number there.
            showUnread(0);
        };
        // Only when a new page really arrives: a link that the app stops starts a navigation
        // too, and leaves the signed-in page where it was.
        contents.on("did-navigate", pageGone);
        contents.on("render-process-gone", () => {
            pageGone();
            if (!quitting) loadSite(window, home);
        });
        /** A Genos address that answered with the server's own error page, until it is put away. */
        let serverError: string | null = null;
        const showOffline = (url: string, why?: "server") => {
            offlineTarget = isGenosUrl(url, origin) ? url : home;
            log("page-offline");
            const query = new URLSearchParams();
            if (why) query.set(why, "");
            if (retryingOffline) query.set("tried", "");
            void window.loadURL(`${localUrl("offline.html")}?${query}`);
        };
        // The server is down: its error page is not shown. This sees the answer the page got, also
        // when the site's service worker passed it on. What a loaded page asks for is not seen here.
        contents.on("did-navigate", (_event, url, status) => {
            if (url.startsWith(`${LOCAL_ORIGIN}/`)) return;
            serverError = status >= 500 && isGenosUrl(url, origin) ? url : null;
            // The window's preload has stopped the page before anything of it was drawn.
            if (serverError) showOffline(url, "server");
        });
        contents.on("did-finish-load", () => {
            // The stopped error page is not a loaded Genos page.
            if (serverError) {
                if (!contents.getURL().startsWith(`${LOCAL_ORIGIN}/`)) return;
                // Back must not lead to it, and a long outage must not fill the history with it.
                const history = contents.navigationHistory;
                const before = history.getActiveIndex() - 1;
                if (before >= 0 && history.getEntryAtIndex(before)?.url === serverError) {
                    history.removeEntryAtIndex(before);
                }
                serverError = null;
            }
            // Back must not lead from "Update Genos" into Genos.
            if (contents.getURL().startsWith(localUrl("update.html"))) {
                contents.navigationHistory.clear();
            }
            if (isGenosUrl(contents.getURL(), origin)) {
                retryingOffline = false;
                // Back must not lead to the no-network page.
                const history = contents.navigationHistory;
                for (let index = history.length() - 1; index >= 0; index--) {
                    const entry = history.getEntryAtIndex(index);
                    if (entry?.url.startsWith(`${LOCAL_ORIGIN}/`))
                        history.removeEntryAtIndex(index);
                }
                log("page-loaded");
            }
        });
        contents.on("did-fail-load", (_event, code, _description, url, isMainFrame) => {
            // -3 is a load that was cancelled, for example by the next one.
            if (!isMainFrame || code === -3 || !/^https?:/.test(url)) return;
            showOffline(url);
        });
        // The no-network page's button. The rule for every page stops the navigation itself.
        contents.on("will-navigate", (details) => {
            if (!contents.getURL().startsWith(`${LOCAL_ORIGIN}/`)) return;
            // The download page, in the person's own browser.
            if (details.url === GET_UPDATE_URL) return openExternal(`${origin}/download`);
            if (details.url === CHECK_UPDATE_URL) {
                return void update.check().then((answered) => {
                    // Still too old: the same page says what came of the look.
                    const result = answered ? "checked" : "unreached";
                    if (update.outdated) void window.loadURL(localUrl(`update.html?${result}`));
                });
            }
            if (details.url !== RETRY_URL) return;
            // If this try fails too, the page says so.
            retryingOffline = true;
            setImmediate(() => loadSite(window, offlineTarget));
        });
        contents.on("will-prevent-unload", (event) => {
            // The window may be hidden; the question must be seen.
            window.show();
            const leave = dialog.showMessageBoxSync(window, {
                type: "warning",
                message: "Genos may have changes that are not saved yet.",
                buttons: ["Stay", "Leave"],
                defaultId: 0,
                cancelId: 0,
            });
            if (leave === 1) event.preventDefault();
            else quitting = false;
        });
        addContextMenu(contents, openExternal);
        const first = firstPage ? `${origin}${firstPage}` : home;
        loadSite(window, first);
        firstPage = null;
        return window;
    };

    // ---------------------------------------------------------------- find on the page

    const createFindView = () => {
        const view = new WebContentsView({
            webPreferences: windowPreferences({
                preload: fromApp("dist", "preload", "local.cjs"),
                partition: LOCAL_PARTITION,
                isPackaged: app.isPackaged,
            }),
        });
        view.setBackgroundColor("#00000000");
        const load = () => {
            if (!view.webContents.isDestroyed()) {
                void view.webContents.loadURL(localUrl("find.html"));
            }
        };
        retryFailedLoads(view.webContents, load);
        load();
        return view;
    };

    /** The Genos window's bar, unless the person is in another of the app's windows. */
    const findInSite = () => {
        if (!siteWindow?.isVisible()) return null;
        const focused = BrowserWindow.getFocusedWindow();
        return focused && focused !== siteWindow ? null : findBar;
    };

    // ---------------------------------------------------------------- quick capture

    const captureState = (): CaptureState => ({ draft: store.draft(), saving: capture.saving });

    const capture = createCapture({
        store,
        send: (request) => {
            const contents = siteWindow?.webContents;
            if (!contents || !pageReady || !isGenosUrl(contents.getURL(), origin)) return false;
            contents.send(Channel.siteCapture, request);
            return true;
        },
        unavailable: () =>
            siteWindow?.webContents.getURL().startsWith(`${LOCAL_ORIGIN}/`)
                ? "offline"
                : "not-ready",
        onLate: (result, kind) =>
            captureWindow?.webContents.send(Channel.captureLate, result, kind),
        timeoutMs: app.isPackaged
            ? undefined
            : Number(process.env.GENOS_DESKTOP_CAPTURE_TIMEOUT_MS) || undefined,
    });

    const createLocalWindow = (
        page: string,
        options: Electron.BrowserWindowConstructorOptions
    ): BrowserWindow => {
        const window = new BrowserWindow({
            show: false,
            resizable: false,
            minimizable: false,
            maximizable: false,
            fullscreenable: false,
            backgroundColor: nativeTheme.shouldUseDarkColors ? "#17161c" : "#ffffff",
            ...options,
            webPreferences: windowPreferences({
                preload: fromApp("dist", "preload", "local.cjs"),
                partition: LOCAL_PARTITION,
                isPackaged: app.isPackaged,
            }),
        });
        const load = () => {
            if (!window.isDestroyed()) void window.loadURL(localUrl(page));
        };
        retryFailedLoads(window.webContents, load);
        load();
        return window;
    };

    const createCaptureWindow = (): BrowserWindow => {
        const window = createLocalWindow("capture.html", {
            width: 520,
            height: 230,
            frame: false,
            title: "Quick capture",
            alwaysOnTop: true,
            skipTaskbar: true,
            // A panel takes the keys without bringing the whole app forward, and hands them
            // back to the program the person was in.
            ...(isMac ? { type: "panel" as const } : {}),
        });
        if (isMac) {
            window.setVisibleOnAllWorkspaces(true, {
                visibleOnFullScreen: true,
                skipTransformProcessType: true,
            });
        }
        window.on("close", (event) => {
            if (quitting) return;
            event.preventDefault();
            window.hide();
        });
        window.on("closed", () => (captureWindow = null));
        return window;
    };

    const openCapture = () => {
        // An app that is too old has nothing to save into: it says so instead.
        if (update.outdated) return showSite();
        const window = (captureWindow ??= createCaptureWindow());
        const present = () => {
            const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
            const [width] = window.getSize();
            window.setPosition(
                Math.round(area.x + (area.width - width!) / 2),
                Math.round(area.y + area.height * 0.22)
            );
            window.webContents.send(Channel.captureShown, captureState());
            window.show();
            window.focus();
        };
        // "Stop loading", not "finish load": between the two the window still counts as loading,
        // and an event that has already fired would leave it never shown.
        if (window.webContents.isLoading()) window.webContents.once("did-stop-loading", present);
        else present();
    };

    // ---------------------------------------------------------------- notifications and sound

    // Choosing the sound works on a Mac, where it is played with the notification.
    const soundAvailable = () => process.platform === "darwin";
    const sounds = createSounds({
        dataDir: app.getPath("userData"),
        soundsDir:
            (!app.isPackaged && process.env.GENOS_DESKTOP_SOUNDS_DIR) ||
            join(app.getPath("home"), "Library", "Sounds"),
        builtInDir: app.isPackaged ? process.resourcesPath : fromApp("assets", "sounds"),
    });

    const notifier = createNotifier({
        create: ({ id, title, body, icon, silent, sound }) => {
            const notification = new Notification({
                id,
                title,
                body,
                silent,
                ...(sound ? { sound } : {}),
                ...(icon ? { icon: nativeImage.createFromDataURL(icon) } : {}),
            });
            notification.on("show", () => log("notification-shown"));
            notification.on("failed", () => log("notification-failed"));
            return notification;
        },
        choice: () => (soundAvailable() ? store.settings().sound : "system"),
        soundName: (choice) => sounds.nameFor(choice),
        clicked: (id) => {
            showSite();
            const contents = siteWindow?.webContents;
            if (contents && isGenosUrl(contents.getURL(), origin)) {
                contents.send(Channel.siteNotifyClicked, id);
            }
        },
    });

    const soundState = (): SoundState | null => {
        if (!soundAvailable()) return null;
        const { sound: choice, ownSoundName: ownName } = store.settings();
        return { choice, ownName, problem: choice === "own" ? sounds.problem() : null };
    };

    const chooseSoundKind = (choice: unknown) => {
        if (soundAvailable() && isSoundChoice(choice)) {
            if (choice !== "own" || !sounds.ownProblem()) {
                store.saveSettings({ sound: choice });
                sounds.sync(choice);
            }
        }
        return appSettings();
    };

    /** The name of the file picked in the dialog, until its sound is kept. */
    let pickedName: string | null = null;

    /** The only way a file is read: the person picks it in the system's dialog. */
    const pickSound = async (): Promise<PickedSound> => {
        pickedName = null;
        if (!settingsWindow || !soundAvailable()) return null;
        const { canceled, filePaths } = await dialog.showOpenDialog(settingsWindow, {
            message: "Choose a sound of 10 seconds at most.",
            properties: ["openFile"],
            filters: [{ name: "Sound", extensions: SOUND_SOURCE_EXTENSIONS }],
        });
        const file = filePaths[0];
        if (canceled || !file) return null;
        try {
            const stat = statSync(file);
            if (!stat.isFile()) return { error: "not-audio" };
            if (stat.size > MAX_SOUND_SOURCE_BYTES) return { error: "too-large" };
            const bytes = new Uint8Array(readFileSync(file));
            pickedName = basename(file);
            return { bytes };
        } catch {
            return { error: "not-audio" };
        }
    };

    const saveSound = (bytes: unknown) => {
        const name = pickedName;
        pickedName = null;
        if (!name || !(bytes instanceof Uint8Array) || !sounds.keepOwn(bytes)) {
            return { ...appSettings(), error: "not-saved" as const };
        }
        store.saveSettings({ sound: "own", ownSoundName: name });
        sounds.sync("own");
        return appSettings();
    };

    /** The computer's normal sound cannot be read as a file: a notification plays it. */
    const testSound = (): Promise<SoundTest> => {
        if (!notifications) return Promise.resolve("off");
        const test = new Notification({
            id: "genos-sound-test",
            title: "Genos",
            body: "This is the normal notification sound.",
        });
        return new Promise((resolve) => {
            const timer = setTimeout(() => resolve("shown"), 2000);
            test.on("failed", () => {
                log("notification-failed");
                clearTimeout(timer);
                resolve("failed");
            });
            test.show();
            setTimeout(() => test.close(), 6000);
        });
    };

    // ---------------------------------------------------------------- the shortcut

    const shortcut = createShortcut(globalShortcut, store.settings().shortcut, openCapture);

    const shortcutState = (): ShortcutState => ({
        shortcut: shortcut.current,
        registered: shortcut.registered,
        isDefault: shortcut.current === DEFAULT_SHORTCUT,
        isMac,
    });

    const changeShortcut = (next: unknown) => {
        const outcome = shortcut.change(next as string);
        if (outcome === "ok") store.saveSettings({ shortcut: shortcut.current });
        refreshTray();
        return { ...shortcutState(), error: outcome === "ok" ? undefined : outcome };
    };

    // macOS and Windows keep the list of programs that start at login; on Linux it is a file in
    // the person's autostart folder. A packaged app is its own program.
    const autostart = createAutostart(
        autostartFile(process.env, homedir()),
        process.execPath,
        app.isPackaged ? [HIDDEN_SWITCH] : [app.getAppPath(), HIDDEN_SWITCH]
    );
    // Windows finds the item again only when it is asked for by the same command.
    const loginArgs = (): [Electron.LoginItemSettingsOptions] | [] =>
        process.platform === "win32" ? [loginItem(process.execPath, installedOnWindows())] : [];
    const startAtLogin = () =>
        process.platform === "linux"
            ? autostart.enabled()
            : app.getLoginItemSettings(...loginArgs()).openAtLogin;

    const appSettings = (): AppSettings => ({
        ...shortcutState(),
        notifications,
        startAtLogin: startAtLogin(),
        sound: soundState(),
        media: isMac ? null : store.settings().media,
    });

    const openSettings = () => {
        if (!settingsWindow) {
            settingsWindow = createLocalWindow("settings.html", {
                width: 420,
                height: 440,
                title: "Settings",
            });
            settingsWindow.setMenuBarVisibility(false);
            settingsWindow.once("ready-to-show", () => settingsWindow?.show());
            settingsWindow.on("closed", () => {
                settingsWindow = null;
                // It may have been closed while waiting for new keys.
                if (!quitting) {
                    shortcut.start();
                    refreshTray();
                }
            });
        } else {
            settingsWindow.show();
            settingsWindow.focus();
        }
    };

    // ---------------------------------------------------------------- menus

    const actions: MenuActions = {
        openGenos: showSite,
        quickCapture: openCapture,
        settings: openSettings,
        back: () => siteWindow?.webContents.navigationHistory.goBack(),
        forward: () => siteWindow?.webContents.navigationHistory.goForward(),
        find: () => findInSite()?.open(),
        findNext: (forward) => findInSite()?.step(forward),
        quit: () => app.quit(),
        checkForUpdates: () => autoUpdate?.check(true),
        restartToUpdate: () => autoUpdate?.restart(),
    };

    const refreshMenu = () => {
        const menu = Menu.buildFromTemplate(
            appMenu({ isMac, isPackaged: app.isPackaged, update: menuUpdate() }, actions)
        );
        const edit = menu.items.find((item) => item.role?.toLowerCase() === "editmenu");
        for (const item of findItems(actions)) edit?.submenu?.append(new MenuItem(item));
        Menu.setApplicationMenu(menu);
    };

    const screenPicker = createScreenPicker((count, closed) => {
        const parent = siteWindow!;
        const columns = Math.min(count, 3);
        const window = createLocalWindow("screens.html", {
            width: columns * 264 + 40,
            height: Math.ceil(count / 3) * 190 + 136,
            useContentSize: true,
            title: "Share your screen",
            parent,
            modal: true,
        });
        window.setMenu(null);
        window.once("ready-to-show", () => window.show());
        // A page that never comes must not leave a question nobody can see.
        setTimeout(() => {
            if (!window.isDestroyed() && !window.isVisible()) window.destroy();
        }, REVEAL_AFTER_MS);
        // Closing the Genos window only hides it: the question goes with it.
        const close = () => window.destroy();
        parent.once("hide", close);
        window.once("closed", () => {
            if (!parent.isDestroyed()) parent.removeListener("hide", close);
            closed();
        });
        return window;
    });

    const refreshTray = () => {
        const count = process.platform === "darwin" ? 0 : unread;
        tray?.setContextMenu(
            Menu.buildFromTemplate(trayMenu(shortcut, actions, menuUpdate(), count))
        );
    };

    const createTray = () => {
        // A Mac colours its black picture to fit the menu bar. Elsewhere it is shown as it is,
        // and black would not be seen on a dark taskbar: the Genos logo goes there.
        const picture = isMac
            ? "trayTemplate.png"
            : process.platform === "win32"
              ? "icon.ico"
              : "logo.png";
        let icon = nativeImage.createFromPath(fromApp("assets", picture));
        if (isMac) icon.setTemplateImage(true);
        else if (process.platform === "linux") icon = icon.resize({ width: 32, height: 32 });
        trayPicture = icon;
        tray = new Tray(icon);
        tray.setToolTip("Genos");
        // A click opens the menu on a Mac; on Windows and Linux it is expected to open the app.
        if (!isMac) tray.on("click", showSite);
        refreshTray();
    };

    // ---------------------------------------------------------------- unread

    let unread = 0;
    let trayPicture: Electron.NativeImage | null = null;
    /** True while the tray shows the dot, so that the pictures are only changed when needed. */
    let trayMarked = false;

    const toImage = ({ width, height, data }: Bitmap, scaleFactor = 1) =>
        nativeImage.createFromBitmap(data, { width, height, scaleFactor });

    /** The number on the taskbar button, which Windows has and nothing else here does. */
    const markTaskbar = () => {
        if (process.platform !== "win32" || !siteWindow) return;
        const picture = unread ? toImage(countBadge(unread), 2) : null;
        siteWindow.setOverlayIcon(picture, unread ? `${unread} unread` : "");
    };

    /**
     * Windows and Linux show no number on the app's icon by themselves (a Mac does, in the Dock;
     * some Linux docks do). The icon by the clock gets a dot, its menu and tooltip say how many
     * (Ubuntu shows no tooltip), and on Windows the taskbar button gets the number.
     */
    const markUnread = () => {
        if (process.platform === "darwin") return;
        markTaskbar();
        if (!tray || !trayPicture) return;
        tray.setToolTip(unread ? `Genos: ${unread} unread` : "Genos");
        refreshTray();
        if (trayMarked === unread > 0) return;
        trayMarked = unread > 0;
        if (!trayMarked) return tray.setImage(trayPicture);
        // The .ico of Windows has its own small pictures, so it is resized for the dot only.
        const small = trayPicture.resize({ width: 32, height: 32 });
        const { width, height } = small.getSize();
        tray.setImage(toImage(withDot({ width, height, data: small.toBitmap() })));
    };

    const showUnread = (count: number) => {
        unread = count;
        app.setBadgeCount(count);
        markUnread();
    };

    // ---------------------------------------------------------------- messages from windows

    const senderOf = (
        event: IpcMainEvent | IpcMainInvokeEvent,
        window: { webContents: WebContents } | null
    ) => ({
        fromExpectedWindow: !!window && event.sender === window.webContents,
        isMainFrame: !!event.senderFrame && event.senderFrame === event.sender.mainFrame,
        frameOrigin: event.senderFrame?.origin,
    });

    const fromSite = (event: IpcMainEvent | IpcMainInvokeEvent) =>
        isTrustedSender(senderOf(event, siteWindow), origin);
    const fromLocal = (event: IpcMainEvent | IpcMainInvokeEvent, window: BrowserWindow | null) =>
        isTrustedSender(senderOf(event, window), LOCAL_ORIGIN);

    /** A request from one of the app's own pages; refused from anywhere else. */
    const handleLocal = (
        channel: string,
        from: () => BrowserWindow | null,
        handler: (argument: unknown) => unknown
    ) => {
        ipcMain.handle(channel, (event, argument: unknown) => {
            if (!fromLocal(event, from())) throw new Error("Refused");
            return handler(argument);
        });
    };

    const listen = () => {
        // Asked by each new page of the Genos window, Genos or the app's own.
        ipcMain.handle(Channel.windowStripAsk, (event) => {
            if (!fromSite(event) && !fromLocal(event, siteWindow)) throw new Error("Refused");
            return isMac && !siteWindow?.isFullScreen();
        });
        ipcMain.on(Channel.siteReady, (event, ready: unknown) => {
            if (fromSite(event) && typeof ready === "boolean") pageReady = ready;
        });
        ipcMain.on(Channel.siteResult, (event, value: unknown) => {
            const result = fromSite(event) ? parsePageResult(value) : null;
            if (result) capture.receive(result);
        });

        ipcMain.on(Channel.siteOpenReady, (event, ready: unknown) => {
            if (fromSite(event) && typeof ready === "boolean") openReady = ready;
        });
        ipcMain.on(Channel.siteOpenAnswer, (event, value: unknown) => {
            const answer = fromSite(event) ? parsePageResult(value) : null;
            if (answer) openRequests.receive(answer);
        });

        ipcMain.on(Channel.siteSignInReady, (event, ready: unknown) => {
            if (fromSite(event) && typeof ready === "boolean") signInReady = ready;
        });
        ipcMain.on(Channel.siteSignInAnswer, (event, value: unknown) => {
            const answer = fromSite(event) ? parseSignInAnswer(value) : null;
            if (answer) signInPage.receive(answer);
        });
        ipcMain.on(Channel.siteUnread, (event, value: unknown) => {
            const count = fromSite(event) ? parseCount(value) : null;
            if (count !== null) showUnread(count);
        });
        ipcMain.on(Channel.siteShow, (event) => {
            if (fromSite(event)) showSite();
        });
        ipcMain.on(Channel.siteNotify, (event, value: unknown) => {
            // Switched off here, nothing is raised, whatever the page thinks.
            if (!fromSite(event) || !notifications) return;
            const notification = parseNotification(value);
            if (notification) notifier.show(notification);
        });
        ipcMain.handle(Channel.siteConnectBegin, (event, provider: unknown) => {
            if (!fromSite(event) || !isConnectProvider(provider)) throw new Error("Refused");
            return signIn.beginConnect(provider);
        });
        ipcMain.handle(Channel.siteConnectOpen, (event, url: unknown) => {
            if (!fromSite(event)) throw new Error("Refused");
            return signIn.openConnect(url);
        });

        ipcMain.on(Channel.siteTheme, (event, theme: unknown) => {
            if (!fromSite(event) || !isPageTheme(theme)) return;
            siteTheme = theme;
            findBar?.theme();
        });
        const fromFind = (event: IpcMainEvent) => {
            const contents = findBar?.contents();
            return isTrustedSender(
                senderOf(event, contents ? { webContents: contents } : null),
                LOCAL_ORIGIN
            );
        };
        ipcMain.on(Channel.findQuery, (event, text: unknown) => {
            if (!fromFind(event) || typeof text !== "string") return;
            findBar?.search(text.slice(0, MAX_FIND_LENGTH));
        });
        ipcMain.on(Channel.findStep, (event, forward: unknown) => {
            if (fromFind(event)) findBar?.step(forward !== false);
        });
        ipcMain.on(Channel.findClose, (event) => {
            if (fromFind(event)) findBar?.close();
        });

        const captureOnly = () => captureWindow;
        handleLocal(Channel.captureLoad, captureOnly, captureState);
        handleLocal(Channel.captureDraft, captureOnly, (value) => {
            const draft = parseDraft(value);
            if (draft) store.saveDraft(draft);
        });
        handleLocal(Channel.captureSave, captureOnly, (value) => {
            const draft = parseDraft(value);
            return draft ? capture.save(draft) : { ok: false, reason: "too-long" };
        });
        ipcMain.on(Channel.captureHide, (event) => {
            if (fromLocal(event, captureWindow)) captureWindow?.hide();
        });
        ipcMain.on(Channel.captureOpenGenos, (event) => {
            if (!fromLocal(event, captureWindow)) return;
            captureWindow?.hide();
            showSite();
        });

        const screensOnly = () => screenPicker.window();
        handleLocal(Channel.screensGet, screensOnly, () => screenPicker.pictures());
        handleLocal(Channel.screensAnswer, screensOnly, (screen) => screenPicker.answer(screen));
        const settingsOnly = () => settingsWindow;
        handleLocal(Channel.settingsGet, settingsOnly, appSettings);
        handleLocal(Channel.settingsSetNotifications, settingsOnly, (on) => {
            if (typeof on === "boolean") {
                notifications = on;
                store.saveSettings({ notifications });
            }
            return appSettings();
        });
        handleLocal(Channel.settingsSetMedia, settingsOnly, (answer) => {
            if (!isMac && isMediaAnswer(answer)) store.saveSettings({ media: answer });
            return appSettings();
        });
        handleLocal(Channel.settingsSetStartAtLogin, settingsOnly, (on) => {
            if (typeof on === "boolean") {
                if (process.platform === "linux") autostart.set(on);
                else app.setLoginItemSettings({ openAtLogin: on, ...loginArgs()[0] });
            }
            return appSettings();
        });
        handleLocal(Channel.settingsSetSound, settingsOnly, chooseSoundKind);
        handleLocal(Channel.settingsChooseSound, settingsOnly, pickSound);
        handleLocal(Channel.settingsSaveSound, settingsOnly, saveSound);
        handleLocal(Channel.settingsSoundData, settingsOnly, () =>
            sounds.read(store.settings().sound)
        );
        handleLocal(Channel.settingsTestSound, settingsOnly, testSound);
        handleLocal(Channel.settingsSetShortcut, settingsOnly, changeShortcut);
        handleLocal(Channel.settingsReset, settingsOnly, () => changeShortcut(DEFAULT_SHORTCUT));
        handleLocal(Channel.settingsRecording, settingsOnly, (recording) => {
            if (recording === true) shortcut.pause();
            else shortcut.start();
            refreshTray();
        });
    };

    // ---------------------------------------------------------------- rules for every page

    app.on("web-contents-created", (_event, contents: WebContents) => {
        const isSite = () => contents === siteWindow?.webContents;

        const guard = (event: { preventDefault(): void }, url: string) => {
            const where = isSite() ? classifyNavigation(url, origin) : "blocked";
            if (where === "inside") return;
            event.preventDefault();
            if (where === "sign-in") void signIn.providerPage(url);
            else if (where === "external") openExternal(url);
        };
        contents.on("will-navigate", (details) => guard(details, details.url));
        contents.on("will-redirect", (details) => {
            if (details.isMainFrame) guard(details, details.url);
        });
        contents.on("will-attach-webview", (event) => event.preventDefault());
        // No page gets a window of its own.
        contents.setWindowOpenHandler(({ url }) => {
            // The same rule as a link in the window: loadURL below would not ask it again.
            const where = classifyNavigation(url, origin);
            if (where === "inside") {
                loadSite(siteWindow, url);
                showSite();
            } else if (where === "sign-in") {
                void signIn.providerPage(url);
            } else if (where === "external") {
                openExternal(url);
            }
            return { action: "deny" };
        });
    });

    const restrictSessions = () => {
        const site = session.fromPartition(SITE_PARTITION);
        const fromSiteWindow = (contents: WebContents | null) =>
            !!contents && contents === siteWindow?.webContents;
        // Switched off in the settings, notifications are refused like the rest.
        const allowed: typeof isAllowedPermission = (request, at) =>
            (request.permission !== "notifications" || notifications) &&
            isAllowedPermission(request, at);

        // macOS 15 and later has a picker of its own.
        const systemPicker = isMac && Number.parseInt(process.getSystemVersion(), 10) >= 15;
        const screenShare = createScreenShare({
            origin,
            systemPicker,
            siteFrame: () => siteWindow?.webContents.mainFrame ?? null,
            screens: () =>
                desktopCapturer.getSources({
                    types: ["screen"],
                    // A still picture of each screen, for the window that shows them.
                    thumbnailSize: isMac ? { width: 0, height: 0 } : { width: 480, height: 270 },
                }),
            pickScreen: isMac
                ? undefined
                : async (screens) => {
                      if (!siteWindow) return null;
                      showSite();
                      return screenPicker.pick(screens);
                  },
            choose: async (question) => {
                if (!siteWindow) return question.cancelId;
                showSite();
                return (await dialog.showMessageBox(siteWindow, question)).response;
            },
        });
        const media = createMediaAccess({
            answer: () => store.settings().media,
            keep: (answer) => {
                store.saveSettings({ media: answer });
                // An open Settings window reads it again.
                settingsWindow?.webContents.reload();
            },
            choose: async (question) => {
                if (!siteWindow) return null;
                showSite();
                return (await dialog.showMessageBox(siteWindow, question)).response;
            },
        });
        site.setPermissionRequestHandler((contents, permission, callback, details) => {
            const granted = allowed(
                {
                    permission,
                    requester: details.requestingUrl,
                    isMainFrame: details.isMainFrame,
                    fromSiteWindow: fromSiteWindow(contents),
                },
                origin
            );
            // The screen only after the person says so, however the page asked.
            if (granted && permission === "display-capture") {
                const types = "mediaTypes" in details ? details.mediaTypes : undefined;
                return void screenShare.permit(types).then(callback);
            }
            // The microphone and camera: a Mac asks by itself; elsewhere the app does, once.
            if (granted && permission === "media" && !isMac) {
                return void media.permit().then(callback);
            }
            callback(granted);
        });
        site.setDisplayMediaRequestHandler(screenShare.give, { useSystemPicker: systemPicker });
        site.setPermissionCheckHandler(
            (contents, permission, requestingOrigin, details) =>
                allowed(
                    {
                        permission,
                        requester: requestingOrigin || details.requestingUrl,
                        isMainFrame: details.isMainFrame,
                        fromSiteWindow: fromSiteWindow(contents),
                    },
                    origin
                ) &&
                (permission !== "media" || isMac || media.allowed())
        );
        site.setDevicePermissionHandler(() => false);
        serveLocalPages(site, OFFLINE_FILES);
        // The page clears what it keeps itself at a sign-out. What only the app can clear goes here,
        // so that the next person at this computer does not find it: text that was not saved yet,
        // and the browser's copies of files that were opened.
        const leaveNothing = () => {
            store.saveDraft({ kind: "todo", text: "" });
            findBar?.forget();
            void site.clearCache().catch(() => log("the cache could not be cleared"));
        };
        site.cookies.on("changed", (_event, cookie, cause, removed) => {
            if (isSignOut({ cookie, cause, removed }, apiOrigin)) return leaveNothing();
            // A session that ran out or was ended elsewhere takes no cookie back. The next
            // person's session shows it.
            const owner = removed ? null : sessionOwner(cookie, apiOrigin);
            if (!owner || owner === store.owner()) return;
            if (store.owner()) leaveNothing();
            store.saveOwner(owner);
        });

        const local = session.fromPartition(LOCAL_PARTITION);
        local.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
        local.setPermissionCheckHandler(() => false);
        local.setDevicePermissionHandler(() => false);
        serveLocalPages(local, LOCAL_FILES);
    };

    // ---------------------------------------------------------------- life of the app

    // macOS hands an address of the app's scheme over as an event; Windows and Linux start a
    // second copy with it, which passes its arguments here and ends.
    app.on("open-url", (event, url) => {
        event.preventDefault();
        openAppAddress(url);
    });
    // A genosai.dev link itself, once the app is signed by Apple and the site lists it.
    app.on("continue-activity", (event, type, _userInfo, details) => {
        if (type !== "NSUserActivityTypeBrowsingWeb" || !details?.webpageURL) return;
        const path = parseGenosLink(details.webpageURL, origin);
        if (!path) return;
        event.preventDefault();
        openPage(path);
    });
    // A genosai.dev link itself. macOS sends it only to a build signed with the right to the
    // site's links, which the site names too; every other build never gets this.
    app.on("continue-activity", (event, type, _userInfo, details) => {
        if (type !== "NSUserActivityTypeBrowsingWeb" || !details?.webpageURL) return;
        const path = parseGenosLink(details.webpageURL, origin);
        if (!path) return;
        event.preventDefault();
        log("web-link");
        openPage(path);
    });
    app.on("second-instance", (_event, argv) => {
        const url = linkIn(argv, APP_SCHEME);
        if (url) openAppAddress(url);
        else showSite();
    });
    // Started by a link while not running: Windows and Linux pass it as an argument.
    if (!isMac) {
        const url = linkIn(process.argv, APP_SCHEME);
        if (url) openAppAddress(url);
    }
    app.on("activate", showSite);
    app.on("before-quit", () => (quitting = true));
    app.on("will-quit", () => globalShortcut.unregisterAll());
    // The app stays in the menu bar with no window open.
    app.on("window-all-closed", () => {});

    void app.whenReady().then(() => {
        if (app.isPackaged) app.setAsDefaultProtocolClient(APP_SCHEME);
        restrictSessions();
        listen();
        if (soundAvailable()) sounds.sync(store.settings().sound);
        startAutoUpdate();
        refreshMenu();
        startQuietly = isMac
            ? app.getLoginItemSettings().wasOpenedAtLogin
            : process.argv.includes(HIDDEN_SWITCH);
        const window = createSiteWindow();
        createTray();
        captureWindow = createCaptureWindow();
        void update.check();
        setInterval(() => void update.check(), UPDATE_CHECK_EVERY_MS);
        offerToMove(window);

        if (!shortcut.start()) {
            window.once("show", () => {
                void dialog
                    .showMessageBox(window, {
                        type: "warning",
                        message: "Another program already uses the quick capture keys.",
                        detail: isMac
                            ? "Choose other keys, or use the menu bar icon."
                            : "Choose other keys, or use the Genos icon by the clock.",
                        buttons: ["Choose keys", "Later"],
                        defaultId: 0,
                        cancelId: 1,
                    })
                    .then(({ response }) => {
                        if (response === 0) openSettings();
                    });
            });
        }
        refreshTray();

        // For the tests, which drive an unpackaged app; a packaged one has no such handle.
        if (!app.isPackaged) {
            Object.assign(globalThis, {
                genosTest: {
                    openCapture,
                    openSettings,
                    showSite,
                    shortcutState,
                    trayMenu: () => trayMenu(shortcut, actions, null, unread),
                },
            });
        }
    });
};

/** The Windows installer's calls: the shortcuts are made or removed, and the app ends. */
const installerStep = (event: SquirrelEvent) => {
    if (event === "uninstall") {
        app.removeAsDefaultProtocolClient(APP_SCHEME);
        app.setLoginItemSettings({ openAtLogin: false, ...loginItem(process.execPath, true) });
    }
    const args = squirrelShortcutArgs(event, basename(process.execPath));
    if (!args) return app.quit();
    // Without the installer's program (the zip), there is nothing to tell it: the app just ends.
    spawn(squirrelUpdater(process.execPath), args, { detached: true })
        .on("error", () => app.quit())
        .on("close", () => app.quit());
};

const installerEvent = process.platform === "win32" ? squirrelEvent(process.argv) : null;

if (!app.isPackaged && process.env.GENOS_DESKTOP_DATA_DIR) {
    app.setPath("userData", process.env.GENOS_DESKTOP_DATA_DIR);
}

if (app.isPackaged && FORBIDDEN_SWITCHES.some((name) => app.commandLine.hasSwitch(name))) {
    app.exit(1);
} else if (installerEvent) {
    installerStep(installerEvent);
} else if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.enableSandbox();
    protocol.registerSchemesAsPrivileged([
        { scheme: LOCAL_SCHEME, privileges: { standard: true, secure: true } },
    ]);
    start();
}
