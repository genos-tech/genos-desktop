import { describe, expect, it } from "vitest";

import {
    ALLOWED_PERMISSIONS,
    classifyNavigation,
    createRateLimit,
    isAllowedPermission,
    isGenosUrl,
    isProviderSignInUrl,
    isSafeExternalUrl,
    isSignOut,
    sessionOwner,
    isTrustedSender,
    PRODUCTION_API_ORIGIN,
    PRODUCTION_ORIGIN,
    resolveOrigin,
} from "../../src/main/security.js";

const origin = PRODUCTION_ORIGIN;

describe("the address the app shows", () => {
    it("is genosai.dev", () => {
        expect(resolveOrigin(false, undefined)).toBe("https://genosai.dev");
    });

    it("cannot be changed in a packaged app", () => {
        expect(resolveOrigin(true, "http://localhost:3000")).toBe(PRODUCTION_ORIGIN);
        expect(resolveOrigin(true, "https://example.com")).toBe(PRODUCTION_ORIGIN);
    });

    it("can be changed in development, to https or to this computer only", () => {
        expect(resolveOrigin(false, "http://localhost:3000/workspace")).toBe(
            "http://localhost:3000"
        );
        expect(resolveOrigin(false, "http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
        expect(resolveOrigin(false, "https://staging.example.com")).toBe(
            "https://staging.example.com"
        );
        expect(() => resolveOrigin(false, "http://example.com")).toThrow();
        expect(() => resolveOrigin(false, "file:///etc/passwd")).toThrow();
        expect(() => resolveOrigin(false, "not an address")).toThrow();
    });
});

describe("what opens inside", () => {
    it.each([
        "https://genosai.dev",
        "https://genosai.dev/workspace/tasks?x=1#y",
        "https://GENOSAI.DEV/signin",
        "https://genosai.dev:443/signin",
    ])("%s", (url) => expect(isGenosUrl(url, origin)).toBe(true));

    it.each([
        "http://genosai.dev/",
        "https://genosai.dev.example.com/",
        "https://example.com/https://genosai.dev",
        "https://genosai.dev@example.com/",
        "https://user:pw@genosai.dev/",
        "https://app.genosai.dev/",
        "https://www.genosai.dev/",
        "https://genosai.dev:8443/",
        "https://genosai.de/",
        "javascript:alert(1)",
        "data:text/html,hi",
        "about:blank",
        "file:///etc/passwd",
        "",
    ])("not %s", (url) => expect(isGenosUrl(url, origin)).toBe(false));

    it("sends web and mail links to the browser and blocks everything else", () => {
        expect(classifyNavigation("https://example.com/a", origin)).toBe("external");
        expect(classifyNavigation("http://example.com/a", origin)).toBe("external");
        expect(classifyNavigation("mailto:someone@example.com", origin)).toBe("external");
        for (const url of [
            "file:///Applications/Calculator.app",
            "javascript:alert(1)",
            "data:text/html,hi",
            "smb://server/share",
            "vscode://open",
            "genos-app://app/capture.html",
            "about:blank",
        ]) {
            expect(classifyNavigation(url, origin)).toBe("blocked");
            expect(isSafeExternalUrl(url)).toBe(false);
        }
    });

    it("sees the start of a Google, GitHub or Apple sign-in", () => {
        for (const url of [
            "https://api.genosai.dev/api/v2/oauth/google/initiate/?intent=login",
            "http://localhost:8000/api/v2/oauth/github/initiate/",
            "https://accounts.google.com/o/oauth2/v2/auth?client_id=1",
            "https://github.com/login/oauth/authorize?client_id=1",
            "https://github.com/apps/genos/installations/new",
            "https://api.genosai.dev/api/v2/oauth/apple/initiate/?intent=login",
            "https://appleid.apple.com/auth/authorize?client_id=1",
        ]) {
            expect(isProviderSignInUrl(url)).toBe(true);
            expect(classifyNavigation(url, origin)).toBe("sign-in");
        }
        expect(classifyNavigation(`${origin}/api/v2/oauth/google/initiate/`, origin)).toBe(
            "sign-in"
        );
        expect(isProviderSignInUrl("https://github.com/genos-tech/genos-desktop")).toBe(false);
        expect(isProviderSignInUrl("https://accounts.google.com/signup")).toBe(false);
        expect(isProviderSignInUrl("https://appleid.apple.com/account")).toBe(false);
        expect(isProviderSignInUrl("https://docs.google.com/document/d/1")).toBe(false);
    });
});

describe("permissions", () => {
    const request = {
        permission: "notifications",
        requester: `${origin}/workspace`,
        isMainFrame: true,
        fromSiteWindow: true,
    };

    it("lists exactly three", () => {
        expect([...ALLOWED_PERMISSIONS].sort()).toEqual([
            "clipboard-sanitized-write",
            "display-capture",
            "fullscreen",
            "media",
            "notifications",
        ]);
    });

    it("allows a listed one to the Genos page", () => {
        for (const permission of ALLOWED_PERMISSIONS) {
            expect(isAllowedPermission({ ...request, permission }, origin)).toBe(true);
        }
    });

    it.each([
        "geolocation",
        "clipboard-read",
        "openExternal",
        "fileSystem",
        "hid",
        "serial",
        "usb",
        "midi",
        "unknown",
    ])("refuses %s", (permission) => {
        expect(isAllowedPermission({ ...request, permission }, origin)).toBe(false);
    });

    it("refuses a listed one to anyone else", () => {
        expect(isAllowedPermission({ ...request, isMainFrame: false }, origin)).toBe(false);
        expect(isAllowedPermission({ ...request, fromSiteWindow: false }, origin)).toBe(false);
        expect(isAllowedPermission({ ...request, requester: undefined }, origin)).toBe(false);
        expect(isAllowedPermission({ ...request, requester: "https://example.com/" }, origin)).toBe(
            false
        );
    });
});

describe("who may send a message", () => {
    const sender = { fromExpectedWindow: true, isMainFrame: true, frameOrigin: origin };

    it("is the top frame of the Genos window on the exact address", () => {
        expect(isTrustedSender(sender, origin)).toBe(true);
    });

    it("is nobody else", () => {
        expect(isTrustedSender({ ...sender, fromExpectedWindow: false }, origin)).toBe(false);
        expect(isTrustedSender({ ...sender, isMainFrame: false }, origin)).toBe(false);
        expect(isTrustedSender({ ...sender, frameOrigin: "null" }, origin)).toBe(false);
        expect(isTrustedSender({ ...sender, frameOrigin: undefined }, origin)).toBe(false);
        expect(
            isTrustedSender({ ...sender, frameOrigin: "https://genosai.dev.example.com" }, origin)
        ).toBe(false);
    });
});

describe("opening the browser", () => {
    it("is limited, so a page in a loop cannot flood it", () => {
        let now = 0;
        const allow = createRateLimit(2, 1000, () => now);
        expect([allow(), allow(), allow()]).toEqual([true, true, false]);
        now = 1000;
        expect(allow()).toBe(true);
    });
});

describe("an address that only reports the Genos origin", () => {
    it("is not Genos", () => {
        const blob = "blob:https://genosai.dev/6b1c0c1e-9d7a-4f3e-9a55-0d8f3c2b1a00";
        expect(isGenosUrl(blob, PRODUCTION_ORIGIN)).toBe(false);
        expect(classifyNavigation(blob, PRODUCTION_ORIGIN)).toBe("blocked");
    });
});

describe("whose session a cookie holds", () => {
    const value = (claims: unknown) =>
        `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`;
    const cookie = { name: "refresh", domain: "api.genosai.dev", value: value({ user_id: "a-1" }) };
    const owner = (part: Partial<typeof cookie>) =>
        sessionOwner({ ...cookie, ...part }, PRODUCTION_API_ORIGIN);

    it("is read from the session cookie of the API", () => {
        expect(owner({})).toBe("a-1");
        expect(owner({ domain: ".api.genosai.dev" })).toBe("a-1");
    });

    it("is nobody's for any other cookie, or one that cannot be read", () => {
        expect(owner({ name: "known_browser" })).toBeNull();
        expect(owner({ domain: "example.com" })).toBeNull();
        for (const other of ["", "x", "a.b.c", value(null), value({}), value({ user_id: 5 })]) {
            expect(owner({ value: other })).toBeNull();
        }
    });
});

describe("a sign-out", () => {
    const cookie = { name: "refresh", domain: "api.genosai.dev" };
    const change = { cookie, cause: "expired-overwrite", removed: true };
    const is = (part: Partial<Parameters<typeof isSignOut>[0]>) =>
        isSignOut({ ...change, ...part }, PRODUCTION_API_ORIGIN);

    it("is the session cookie of the API being taken back", () => {
        expect(is({})).toBe(true);
        expect(is({ cause: "explicit" })).toBe(true);
    });

    it("is not a renewal, a new cookie, or a cookie of something else", () => {
        expect(is({ cause: "overwrite" })).toBe(false);
        expect(is({ removed: false })).toBe(false);
        expect(is({ cookie: { ...cookie, name: "known_browser" } })).toBe(false);
        expect(is({ cookie: { ...cookie, domain: "example.com" } })).toBe(false);
    });
});
