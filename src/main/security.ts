/** The safety rules, as plain functions so that each one can be tested on its own. */

export const PRODUCTION_ORIGIN = "https://genosai.dev";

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

/** The start of a Google or GitHub sign-in or connection, which this app cannot finish yet. */
export const isProviderSignInUrl = (url: string): boolean => {
    const parsed = parse(url);
    if (!parsed || !["http:", "https:"].includes(parsed.protocol)) return false;
    const { hostname, pathname } = parsed;
    if (/^\/api\/v\d+\/oauth\/(google|github)\/initiate\/?$/.test(pathname)) return true;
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
 * The microphone is not here: Genos has no calls yet. Add it with them.
 */
export const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set([
    "notifications",
    "clipboard-sanitized-write",
    "fullscreen",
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
