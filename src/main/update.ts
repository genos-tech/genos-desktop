/**
 * Whether Genos still takes this version of the app. The server names the lowest one per app; only
 * a clear answer changes anything, so an outage never locks a person out.
 */
export const VERSIONS_PATH = "/api/v2/app/versions/";

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

/** `{desktop: {minimum}}` of a list, or null for anything else. */
export const parseMinimum = (body: unknown): string | null => {
    const minimum = (body as { desktop?: { minimum?: unknown } } | null)?.desktop?.minimum;
    return typeof minimum === "string" && VERSION.test(minimum) ? minimum : null;
};

export const isBelow = (version: string, minimum: string): boolean => {
    const have = version.split(".").map(Number);
    const need = minimum.split(".").map(Number);
    const at = need.findIndex((part, index) => part !== have[index]);
    return at >= 0 && (have[at] ?? 0) < need[at]!;
};

/** An answer that is a list at all: one without this app's entry says there is no limit. */
const isList = (body: unknown): boolean =>
    typeof body === "object" && body !== null && !Array.isArray(body);

export const createUpdateCheck = (options: {
    version: string;
    /** The server's list; throws when it cannot be had. */
    ask: () => Promise<unknown>;
    changed: (outdated: boolean) => void;
}) => {
    let outdated = false;
    return {
        get outdated() {
            return outdated;
        },
        /** True when the server's list was had, whatever it said. */
        async check(): Promise<boolean> {
            let body: unknown;
            try {
                body = await options.ask();
            } catch {
                return false;
            }
            if (!isList(body)) return false;
            const minimum = parseMinimum(body);
            const next = !!minimum && isBelow(options.version, minimum);
            if (next !== outdated) {
                outdated = next;
                options.changed(outdated);
            }
            return true;
        },
    };
};
