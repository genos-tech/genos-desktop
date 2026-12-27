/** The safety rules, as plain functions so that each one can be tested on its own. */

export const PRODUCTION_ORIGIN = "https://genosai.dev";
/** Where the Genos page sends its requests, and the only host a sign-in is opened on. */
export const PRODUCTION_API_ORIGIN = "https://api.genosai.dev";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

const parse = (url: string): URL | null => {
    try {
        return new URL(url);
    } catch {
        return null;
    }
};

/**
 * The one address that opens inside the app. A packaged app always uses the production address:
 * `override` is read in development only, and only for https or this computer.
 */
export const resolveOrigin = (isPackaged: boolean, override: string | undefined): string => {
    if (isPackaged || !override) return PRODUCTION_ORIGIN;
    const url = parse(override);
    if (!url) throw new Error("GENOS_DESKTOP_URL is not an address");
    const local = url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname);
    if (url.protocol !== "https:" && !local) {
        throw new Error("GENOS_DESKTOP_URL must be https, or http on this computer");
    }
    return url.origin;
};

/**
 * The address of the Genos API. Fixed in a packaged app; in development it can be said
 * (`override`), else it goes with the site: production's, or the local site itself.
 */
export const resolveApiOrigin = (
    isPackaged: boolean,
    override: string | undefined,
    siteOrigin: string
): string => {
    if (!isPackaged && override) return resolveOrigin(false, override);
    return siteOrigin === PRODUCTION_ORIGIN || isPackaged ? PRODUCTION_API_ORIGIN : siteOrigin;
};

/**
 * Whether a change of the cookies is the person's sign-out: the API takes its session cookie back.
 * A renewal replaces it, which has another cause.
 */
export const isSignOut = (
    change: { cookie: { name: string; domain?: string }; cause: string; removed: boolean },
    apiOrigin: string
): boolean =>
    change.removed &&
    change.cookie.name === "refresh" &&
    (change.cookie.domain ?? "").replace(/^\./, "") === new URL(apiOrigin).hostname &&
    (change.cause === "expired-overwrite" || change.cause === "explicit");

/**
 * Whose session a cookie of the API holds, or null for any other cookie. Only read, not checked:
 * it decides what is cleared on this computer, never what somebody may do.
 */
export const sessionOwner = (
    cookie: { name: string; domain?: string; value: string },
    apiOrigin: string
): string | null => {
    if (cookie.name !== "refresh") return null;
    if ((cookie.domain ?? "").replace(/^\./, "") !== new URL(apiOrigin).hostname) return null;
    try {
        const claims: unknown = JSON.parse(
            Buffer.from(cookie.value.split(".")[1] ?? "", "base64url").toString("utf8")
        );
        const id = (claims as { user_id?: unknown } | null)?.user_id;
        return typeof id === "string" && id ? id : null;
    } catch {
        return null;
    }
};

/** Exact scheme, host and port; no user name or password in the address. */
export const isGenosUrl = (url: string, origin: string): boolean => {
    const parsed = parse(url);
    // The scheme is compared too: a blob: address reports the origin of the page that made it.
    return (
        !!parsed &&
        parsed.origin === origin &&
        parsed.protocol === new URL(origin).protocol &&
        !parsed.username &&
        !parsed.password
    );
};

/** What may be handed to the computer: web pages and mail, nothing that starts a program. */
export const isSafeExternalUrl = (url: string): boolean => {
    const parsed = parse(url);
    return !!parsed && ["http:", "https:", "mailto:"].includes(parsed.protocol);
};

/** The start of a Google, GitHub or Apple sign-in or connection, which this window must not run. */
export const isProviderSignInUrl = (url: string): boolean => {
    const parsed = parse(url);
    if (!parsed || !["http:", "https:"].includes(parsed.protocol)) return false;
    const { hostname, pathname } = parsed;
    if (/^\/api\/v\d+\/oauth\/(google|github|apple)\/initiate\/?$/.test(pathname)) return true;
    if (hostname === "appleid.apple.com") return pathname.startsWith("/auth/authorize");
    if (hostname === "accounts.google.com") return /^\/(o\/oauth2|signin\/oauth)\//.test(pathname);
    if (hostname === "github.com") {
        return /^\/(login\/oauth\/|apps\/[^/]+\/installations\/)/.test(pathname);
    }
    return false;
};

export type Navigation = "inside" | "sign-in" | "external" | "blocked";

/** Where the main frame of the Genos window is about to go. */
export const classifyNavigation = (url: string, origin: string): Navigation => {
    // Before "inside": a sign-in start must not run in this window, whatever host serves it.
    if (isProviderSignInUrl(url)) return "sign-in";
    if (isGenosUrl(url, origin)) return "inside";
    return isSafeExternalUrl(url) ? "external" : "blocked";
};

/**
 * Everything the Genos page may ask the computer for. All else is refused.
 * - notifications: Genos shows one while its window is hidden.
 * - clipboard-sanitized-write: the "Copy link" and "Copy code" buttons.
 * - fullscreen: videos in notes and messages.
 * - media (microphone and camera) and display-capture (screen share): huddles. A Mac asks the
 *   person itself; before any screen capture the app asks too (screenShare.ts).
 */
export const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set([
    "notifications",
    "clipboard-sanitized-write",
    "fullscreen",
    "media",
    "display-capture",
]);

export type PermissionRequest = {
    permission: string;
    /** The address or origin that asks. */
    requester: string | undefined;
    isMainFrame: boolean;
    /** True for the Genos window, false for any other. */
    fromSiteWindow: boolean;
};

export const isAllowedPermission = (request: PermissionRequest, origin: string): boolean =>
    request.fromSiteWindow &&
    request.isMainFrame &&
    !!request.requester &&
    isGenosUrl(request.requester, origin) &&
    ALLOWED_PERMISSIONS.has(request.permission);

export type Sender = {
    /** The message came from the window that may send it. */
    fromExpectedWindow: boolean;
    /** It came from the top frame, not from something embedded. */
    isMainFrame: boolean;
    /** The origin of that frame, as the browser engine reports it. */
    frameOrigin: string | undefined;
};

export const isTrustedSender = (sender: Sender, origin: string): boolean =>
    sender.fromExpectedWindow && sender.isMainFrame && sender.frameOrigin === origin;

/** Switches that would let another program drive or read the packaged app, or weaken it. */
export const FORBIDDEN_SWITCHES = [
    "remote-debugging-port",
    "remote-debugging-pipe",
    "ignore-certificate-errors",
    "ignore-certificate-errors-spki-list",
    "disable-web-security",
    "no-sandbox",
] as const;

/** At most `limit` within `windowMs`: a page in a loop cannot flood the browser with tabs. */
export const createRateLimit = (limit: number, windowMs: number, now = () => Date.now()) => {
    let times: number[] = [];
    return (): boolean => {
        const current = now();
        times = times.filter((time) => current - time < windowMs);
        if (times.length >= limit) return false;
        times.push(current);
        return true;
    };
};

// ---------------------------------------------------------------- sign-in through the browser

/** The address the browser comes back to, the same as on the server. */
export const APP_SCHEME = "dev.genosai.desktop";
export const APP_REDIRECT_URI = `${APP_SCHEME}:/oauth`;
export const APP_CLIENT_ID = "desktop";
/**
 * The Mac app's return over https (MIP-4061), the same as on the server and the site. Only Apple's
 * sign-in window brings it here: macOS gives it to no other app.
 */
export const MAC_RETURN_URI = "https://genosai.dev/oauth/app/return";
export type ReturnAddress = typeof APP_REDIRECT_URI | typeof MAC_RETURN_URI;

/** What the server makes: a one-time code is 43 characters. */
const CODE = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9._~-]{16,256}$/;
const MAX_CONNECT_URL = 4096;

/** What can be connected to an account. */
export type ConnectProvider = "google" | "github";
export const isConnectProvider = (value: unknown): value is ConnectProvider =>
    value === "google" || value === "github";

/** What can sign a person in. Apple only does that: nothing is connected to it. */
export type Provider = ConnectProvider | "apple";
const isProvider = (value: unknown): value is Provider =>
    value === "apple" || isConnectProvider(value);

/** An address on the API with nothing hidden in it, or null. */
const apiUrl = (url: unknown, apiOrigin: string): URL | null => {
    if (typeof url !== "string" || url.length > MAX_CONNECT_URL) return null;
    return isGenosUrl(url, apiOrigin) ? parse(url) : null;
};

/** The start of a sign-in as the Genos page asks for it, on the API's own host only. */
export const parseLoginStart = (
    url: string,
    apiOrigin: string
): { provider: Provider; acceptedTerms: boolean } | null => {
    const parsed = apiUrl(url, apiOrigin);
    if (!parsed || parsed.searchParams.get("intent") !== "login") return null;
    const provider = /^\/api\/v2\/oauth\/([a-z]+)\/initiate\/$/.exec(parsed.pathname)?.[1];
    if (!isProvider(provider)) return null;
    return { provider, acceptedTerms: parsed.searchParams.get("accepted_terms") === "true" };
};

/** The link the server gave the page to start a connect in the browser, or null. */
export const parseConnectUrl = (
    url: unknown,
    apiOrigin: string,
    provider: ConnectProvider
): string | null => {
    const parsed = apiUrl(url, apiOrigin);
    if (!parsed || parsed.hash) return null;
    // GitHub has two flows on the server; the person presses one button.
    const paths = provider === "github" ? ["github", "github_app"] : [provider];
    if (!paths.some((name) => parsed.pathname === `/api/v2/oauth/app/${name}/start/`)) return null;
    const query = [...parsed.searchParams];
    if (query.length !== 1 || query[0]![0] !== "ticket" || !query[0]![1]) return null;
    return parsed.href;
};

export type AppReturn = { code: string; state: string } | { error: "access_denied"; state: string };

/**
 * What the browser handed back to the app. Anyone on the computer can open such an address, so
 * nothing in it is trusted: the shape is exact, and the caller checks the state.
 */
export const parseAppReturn = (
    url: string,
    address: ReturnAddress = APP_REDIRECT_URI
): AppReturn | null => {
    if (!url.startsWith(`${address}?`)) return null;
    const parsed = parse(url);
    if (!parsed || parsed.hash) return null;
    const names = [...parsed.searchParams.keys()].sort().join(",");
    const state = parsed.searchParams.get("state") ?? "";
    if (!STATE.test(state)) return null;
    if (names === "code,state") {
        const code = parsed.searchParams.get("code") ?? "";
        return CODE.test(code) ? { code, state } : null;
    }
    if (names === "error,state" && parsed.searchParams.get("error") === "access_denied") {
        return { error: "access_denied", state };
    }
    return null;
};

const OPEN_LINK = `${APP_SCHEME}:/open?`;
const MAX_LINK = 2048;

/** A page of the workspace, as a path of the Genos address, or null. */
const workspacePath = (path: string, origin: string): string | null => {
    // One leading slash, nothing that parsers disagree about, and no hidden separator.
    if (!/^\/workspace(?=$|[/?])/.test(path) || /[\\\s\p{Cc}]/u.test(path)) return null;
    if (/%2f|%5c/i.test(path.split("?")[0]!)) return null;
    const target = new URL(path, origin);
    // Judged again after dot segments are gone.
    const inside = /^\/workspace(\/|$)/.test(target.pathname) && target.origin === origin;
    return inside ? target.pathname + target.search : null;
};

/**
 * Where a link into Genos leads: the site's own address, or the app's form of it,
 * `dev.genosai.desktop:/open?path=/workspace/...`. Anyone can make such a link, so only a page of
 * the workspace comes out of it, to be loaded on the one Genos address.
 */
export const parseGenosLink = (url: string, origin: string): string | null => {
    if (url.length > MAX_LINK) return null;
    const parsed = parse(url);
    if (!parsed) return null;
    if (url.startsWith(OPEN_LINK)) {
        if (parsed.hash || [...parsed.searchParams.keys()].join() !== "path") return null;
        return workspacePath(parsed.searchParams.get("path")!, origin);
    }
    return isGenosUrl(url, origin) ? workspacePath(parsed.pathname + parsed.search, origin) : null;
};
