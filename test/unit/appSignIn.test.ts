import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppSignIn } from "../../src/main/appSignIn.js";
import {
    APP_REDIRECT_URI,
    parseAppReturn,
    parseConnectUrl,
    parseLoginStart,
    PRODUCTION_API_ORIGIN,
    resolveApiOrigin,
} from "../../src/main/security.js";
import { parseCount, parseSignInAnswer } from "../../src/main/validate.js";

const api = PRODUCTION_API_ORIGIN;
const code = "c".repeat(43);

describe("the address of the Genos API", () => {
    it("is api.genosai.dev, and cannot be changed in a packaged app", () => {
        expect(resolveApiOrigin(true, undefined, "https://genosai.dev")).toBe(
            "https://api.genosai.dev"
        );
        expect(resolveApiOrigin(true, "http://localhost:8890", "https://genosai.dev")).toBe(api);
    });

    it("can be changed in development, to https or to this computer only", () => {
        expect(resolveApiOrigin(false, "http://localhost:8890/api/v2", "http://x")).toBe(
            "http://localhost:8890"
        );
        expect(() => resolveApiOrigin(false, "http://example.com", "http://x")).toThrow();
    });

    it("goes with the site in development when nothing is said", () => {
        expect(resolveApiOrigin(false, undefined, "http://127.0.0.1:5000")).toBe(
            "http://127.0.0.1:5000"
        );
        expect(resolveApiOrigin(false, undefined, "https://genosai.dev")).toBe(api);
    });
});

describe("the start of a Google, GitHub or Apple sign-in by the page", () => {
    it.each([
        [`${api}/api/v2/oauth/google/initiate/?intent=login&next=%2Fjointeam`, "google", false],
        [
            `${api}/api/v2/oauth/github/initiate/?intent=login&next=%2Fjointeam&accepted_terms=true`,
            "github",
            true,
        ],
        [`${api}/api/v2/oauth/apple/initiate/?intent=login&next=%2Fjointeam`, "apple", false],
    ])("is read from %s", (url, provider, acceptedTerms) => {
        expect(parseLoginStart(url, api)).toEqual({ provider, acceptedTerms });
    });

    it.each([
        "https://evil.example/api/v2/oauth/google/initiate/?intent=login",
        "http://api.genosai.dev/api/v2/oauth/google/initiate/?intent=login",
        "https://user@api.genosai.dev/api/v2/oauth/google/initiate/?intent=login",
        "https://api.genosai.dev/api/v2/oauth/google/initiate/?intent=connect",
        "https://api.genosai.dev/api/v2/oauth/apple/initiate/?intent=connect",
        "https://api.genosai.dev/api/v2/oauth/google/initiate/",
        "https://api.genosai.dev/api/v2/oauth/slack/initiate/?intent=login",
        "https://api.genosai.dev/api/v2/oauth/google/initiate/x?intent=login",
        "https://accounts.google.com/o/oauth2/v2/auth?client_id=1",
        "not an address",
    ])("is not read from %s", (url) => expect(parseLoginStart(url, api)).toBeNull());
});

describe("the link that starts a connect in the browser", () => {
    const link = (path: string) => `${api}/api/v2/oauth/app/${path}`;

    it("is the server's own start address with one ticket", () => {
        expect(parseConnectUrl(link("google/start/?ticket=abc:DEF_-1"), api, "google")).toBe(
            link("google/start/?ticket=abc:DEF_-1")
        );
        // The server may run GitHub's two flows; both are the one GitHub button.
        expect(parseConnectUrl(link("github_app/start/?ticket=a"), api, "github")).not.toBeNull();
        expect(parseConnectUrl(link("github/start/?ticket=a"), api, "github")).not.toBeNull();
    });

    it.each([
        ["another host", "https://evil.example/api/v2/oauth/app/google/start/?ticket=a"],
        ["another provider", link("github/start/?ticket=a")],
        ["no ticket", link("google/start/")],
        ["an empty ticket", link("google/start/?ticket=")],
        ["more than the ticket", link("google/start/?ticket=a&next=x")],
        ["two tickets", link("google/start/?ticket=a&ticket=b")],
        ["a fragment", link("google/start/?ticket=a#x")],
        ["another path", `${api}/api/v2/oauth/google/initiate/?ticket=a`],
        ["not text", 7],
        ["too long", link(`google/start/?ticket=${"a".repeat(5000)}`)],
    ])("is refused with %s", (_what, url) => {
        expect(parseConnectUrl(url, api, "google")).toBeNull();
    });
});

describe("the address the browser comes back to", () => {
    const state = "s".repeat(43);

    it("is the app's own, with a code and the state", () => {
        expect(parseAppReturn(`${APP_REDIRECT_URI}?code=${code}&state=${state}`)).toEqual({
            code,
            state,
        });
        expect(parseAppReturn(`${APP_REDIRECT_URI}?error=access_denied&state=${state}`)).toEqual({
            error: "access_denied",
            state,
        });
    });

    it.each([
        `https://genosai.dev/oauth?code=${code}&state=${state}`,
        `dev.genosai.app:/oauth?code=${code}&state=${state}`,
        `dev.genosai.desktop://evil/oauth?code=${code}&state=${state}`,
        `dev.genosai.desktop:/oauth/x?code=${code}&state=${state}`,
        `dev.genosai.desktop:oauth?code=${code}&state=${state}`,
        `${APP_REDIRECT_URI}?code=${code}`,
        `${APP_REDIRECT_URI}?state=${state}`,
        `${APP_REDIRECT_URI}?code=short&state=${state}`,
        `${APP_REDIRECT_URI}?code=${code}&state=${state}&extra=1`,
        `${APP_REDIRECT_URI}?code=${code}&code=${code}&state=${state}`,
        `${APP_REDIRECT_URI}?code=${code}&state=${state}#x`,
        `${APP_REDIRECT_URI}?error=something_else&state=${state}`,
        `${APP_REDIRECT_URI}?code=${code}&error=access_denied&state=${state}`,
        "nonsense",
    ])("is not %s", (url) => expect(parseAppReturn(url)).toBeNull());
});

describe("what the page answers about a sign-in", () => {
    it("keeps only known fields", () => {
        expect(parseSignInAnswer({ id: "1", ok: true, extra: "x" })).toEqual({
            id: "1",
            ok: true,
        });
        expect(
            parseSignInAnswer({
                id: "1",
                ok: true,
                account: { name: "Ken\u0000\u202e", email: "a@example.com", admin: true },
            })
        ).toEqual({ id: "1", ok: true, account: { name: "Ken", email: "a@example.com" } });
        expect(parseSignInAnswer({ id: "1", ok: false, reason: "mfa_password_only" })).toEqual({
            id: "1",
            ok: false,
            reason: "mfa_password_only",
        });
    });

    it("turns an unknown reason into a plain failure and refuses a broken answer", () => {
        expect(parseSignInAnswer({ id: "1", ok: false, reason: "<script>" })).toEqual({
            id: "1",
            ok: false,
            reason: "failed",
        });
        expect(parseSignInAnswer({ ok: true })).toBeNull();
        expect(parseSignInAnswer({ id: "1" })).toBeNull();
        expect(parseSignInAnswer("yes")).toBeNull();
    });
});

describe("one sign-in through the browser", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const setUp = () => {
        const opened: string[] = [];
        let count = 0;
        const flow = createAppSignIn({
            apiOrigin: api,
            open: (url) => (opened.push(url), true),
            random: () => `${++count}`.padEnd(43, "r"),
        });
        return { flow, opened };
    };
    const challengeOf = (verifier: string) =>
        createHash("sha256").update(verifier).digest("base64url");
    const back = (query: string) => `${APP_REDIRECT_URI}?${query}`;

    it("opens the server's start address with the challenge and never the secret", () => {
        const { flow, opened } = setUp();
        expect(flow.startLogin({ provider: "google", acceptedTerms: false })).toBe(true);
        const url = new URL(opened[0]!);
        expect(url.origin + url.pathname).toBe(`${api}/api/v2/oauth/app/google/start/`);
        const verifier = "1".padEnd(43, "r");
        expect(Object.fromEntries(url.searchParams)).toEqual({
            client_id: "desktop",
            redirect_uri: APP_REDIRECT_URI,
            code_challenge: challengeOf(verifier),
            code_challenge_method: "S256",
            state: "2".padEnd(43, "r"),
        });
        expect(opened[0]).not.toContain(verifier);
    });

    it("passes on that the terms were accepted", () => {
        const { flow, opened } = setUp();
        flow.startLogin({ provider: "github", acceptedTerms: true });
        expect(new URL(opened[0]!).searchParams.get("accepted_terms")).toBe("true");
    });

    it("gives the code and the secret out once, only for its own state", () => {
        const { flow } = setUp();
        flow.startLogin({ provider: "google", acceptedTerms: false });
        const state = "2".padEnd(43, "r");
        expect(flow.finish(back(`code=${code}&state=${"x".repeat(43)}`))).toBeNull();
        expect(flow.finish(back(`code=${code}&state=${state}`))).toEqual({
            kind: "login",
            provider: "google",
            code,
            codeVerifier: "1".padEnd(43, "r"),
            clientId: "desktop",
            redirectUri: APP_REDIRECT_URI,
        });
        expect(flow.finish(back(`code=${code}&state=${state}`))).toBeNull();
    });

    it("takes nothing when the app started nothing", () => {
        const { flow } = setUp();
        expect(flow.finish(back(`code=${code}&state=${"s".repeat(43)}`))).toBeNull();
    });

    it("says it was cancelled, and forgets the secret", () => {
        const { flow } = setUp();
        flow.startLogin({ provider: "google", acceptedTerms: false });
        const state = "2".padEnd(43, "r");
        expect(flow.finish(back(`error=access_denied&state=${state}`))).toEqual({
            cancelled: true,
            kind: "login",
            provider: "google",
        });
        expect(flow.finish(back(`code=${code}&state=${state}`))).toBeNull();
    });

    it("gives up after fifteen minutes", () => {
        const { flow } = setUp();
        flow.startLogin({ provider: "google", acceptedTerms: false });
        vi.advanceTimersByTime(15 * 60 * 1000 + 1);
        const late = back(`code=${code}&state=${"2".padEnd(43, "r")}`);
        expect(flow.finish(late)).toEqual({ kind: "login", provider: "google", expired: true });
        // Once: the start is over.
        expect(flow.finish(late)).toBeNull();
    });

    it("keeps only the newest start", () => {
        const { flow } = setUp();
        flow.startLogin({ provider: "google", acceptedTerms: false });
        flow.startLogin({ provider: "github", acceptedTerms: false });
        expect(flow.finish(back(`code=${code}&state=${"2".padEnd(43, "r")}`))).toBeNull();
        expect(flow.finish(back(`code=${code}&state=${"4".padEnd(43, "r")}`))).toMatchObject({
            provider: "github",
        });
    });

    it("connects in two steps: the page asks the server with the challenge, then the link opens", () => {
        const { flow, opened } = setUp();
        const params = flow.beginConnect("google");
        const verifier = "1".padEnd(43, "r");
        expect(params).toEqual({
            client_id: "desktop",
            redirect_uri: APP_REDIRECT_URI,
            code_challenge: challengeOf(verifier),
            code_challenge_method: "S256",
            state: "2".padEnd(43, "r"),
        });
        const link = `${api}/api/v2/oauth/app/google/start/?ticket=t`;
        expect(flow.openConnect("https://evil.example/")).toBe(false);
        expect(opened).toEqual([]);
        expect(flow.openConnect(link)).toBe(true);
        expect(opened).toEqual([link]);
        expect(flow.finish(back(`code=${code}&state=${"2".padEnd(43, "r")}`))).toMatchObject({
            kind: "connect",
            provider: "google",
            codeVerifier: verifier,
        });
    });

    it("does not open a link for a connect it did not begin", () => {
        const { flow, opened } = setUp();
        const link = `${api}/api/v2/oauth/app/google/start/?ticket=t`;
        expect(flow.openConnect(link)).toBe(false);
        flow.startLogin({ provider: "google", acceptedTerms: false });
        expect(flow.openConnect(link)).toBe(false);
        expect(opened).toHaveLength(1);
    });

    it("does not take a return for a connect whose link never opened", () => {
        const { flow } = setUp();
        flow.beginConnect("google");
        expect(flow.finish(back(`code=${code}&state=${"2".padEnd(43, "r")}`))).toBeNull();
    });

    it("makes real secrets when not told how", () => {
        const opened: string[] = [];
        const flow = createAppSignIn({ apiOrigin: api, open: (url) => (opened.push(url), true) });
        flow.startLogin({ provider: "google", acceptedTerms: false });
        flow.startLogin({ provider: "google", acceptedTerms: false });
        const [first, second] = opened.map((url) => new URL(url).searchParams);
        expect(first!.get("state")).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(first!.get("state")).not.toBe(second!.get("state"));
        expect(first!.get("code_challenge")).not.toBe(second!.get("code_challenge"));
    });
});

describe("the reasons the Genos page gives", () => {
    it.each(["off", "signed_in", "failed", "invalid_grant", "mfa_password_only"])(
        "keeps %s as it is",
        (reason) => {
            expect(parseSignInAnswer({ id: "a", ok: false, reason })).toMatchObject({ reason });
        }
    );
});

describe("the number the page gives for the Dock", () => {
    it.each([0, 1, 99_999])("takes %s", (count) => {
        expect(parseCount(count)).toBe(count);
    });

    it.each([-1, 1.5, 100_000, NaN, "3", null, undefined, {}])("refuses %s", (value) => {
        expect(parseCount(value)).toBeNull();
    });
});
