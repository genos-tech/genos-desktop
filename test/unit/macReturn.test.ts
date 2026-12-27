import { describe, expect, it, vi } from "vitest";

import { createAppSignIn } from "../../src/main/appSignIn.js";
import { createMacReturn, type NativeAuthSession } from "../../src/main/macReturn.js";
import {
    APP_REDIRECT_URI,
    MAC_RETURN_URI,
    parseAppReturn,
    PRODUCTION_API_ORIGIN as api,
} from "../../src/main/security.js";
import { createSignInController } from "../../src/main/signInController.js";

const code = "c".repeat(43);
const START = `${api}/api/v2/oauth/google/initiate/?intent=login`;

/** Apple's window, played by the test: `end` is what it calls when it goes. */
const fakeWindow = (starts = true) => {
    const opened: { url: string; host: string; path: string }[] = [];
    let done: (returned: string | null, failure: string) => void = () => undefined;
    const session: NativeAuthSession = {
        available: () => true,
        start: (url, host, path, _window, end) => {
            opened.push({ url, host, path });
            done = end;
            return starts;
        },
        cancel: vi.fn(),
    };
    return {
        session,
        opened,
        end: (returned: string | null, failure = "") => done(returned, failure),
    };
};

/** The app's sign-in as main.ts puts it together. */
const app = (options: { starts?: boolean; offered?: unknown; session?: null } = {}) => {
    const native = fakeWindow(options.starts);
    const browser: string[] = [];
    const loaded: string[] = [];
    const messages: string[] = [];
    const questions: Record<string, unknown>[] = [];
    const macReturn = createMacReturn({
        session: options.session === null ? null : native.session,
        fetchAddress: async () => ("offered" in options ? options.offered : MAC_RETURN_URI),
        anchor: () => Buffer.alloc(8),
        ended: (how) => void controller.windowEnded(how),
        log: () => undefined,
    });
    const flow = createAppSignIn({
        apiOrigin: api,
        open: (url, redirectUri) => {
            if (redirectUri === MAC_RETURN_URI) return macReturn.open(url);
            browser.push(url);
            return true;
        },
    });
    const controller: ReturnType<typeof createSignInController> = createSignInController({
        apiOrigin: api,
        flow,
        macReturn,
        ask: async (question) => {
            questions.push(question);
            return { id: "1", ok: true };
        },
        notify: async ({ message }) => {
            messages.push(message);
            return 0;
        },
        unavailable: () => undefined,
        load: (path) => loaded.push(path),
        show: () => undefined,
        currentPath: () => null,
    });
    const startedWith = (url: string) => new URL(url).searchParams;
    return { native, browser, loaded, messages, questions, controller, startedWith };
};

/** What the server sends the window back to, for the start it was given. */
const returnFor = (start: URLSearchParams) =>
    `${start.get("redirect_uri")}?code=${code}&state=${start.get("state")}`;

describe("a sign-in on a Mac with Apple's window", () => {
    it("starts in the window with the https return, and finishes from what it brings back", async () => {
        const mac = app();
        await mac.controller.providerPage(START);
        expect(mac.browser).toEqual([]);
        expect(mac.native.opened).toHaveLength(1);
        const { url, host, path } = mac.native.opened[0]!;
        expect([host, path]).toEqual(["genosai.dev", "/oauth/app/return"]);
        const start = mac.startedWith(url);
        expect(start.get("redirect_uri")).toBe(MAC_RETURN_URI);
        mac.native.end(returnFor(start));
        await vi.waitFor(() => expect(mac.loaded).toEqual(["/oauth/success#next=%2Fjointeam"]));
        expect(mac.questions.at(-1)).toMatchObject({ step: "finish", redirectUri: MAC_RETURN_URI });
    });

    it("does not take a return to the app's own address, which any program can send", async () => {
        const mac = app();
        await mac.controller.providerPage(START);
        const start = mac.startedWith(mac.native.opened[0]!.url);
        await mac.controller.returned(
            `${APP_REDIRECT_URI}?code=${code}&state=${start.get("state")}`
        );
        expect(mac.loaded).toEqual([]);
    });

    it("forgets the sign-in when the person closes the window", async () => {
        const mac = app();
        await mac.controller.providerPage(START);
        const start = mac.startedWith(mac.native.opened[0]!.url);
        mac.native.end(null, "cancelled");
        await mac.controller.returned(returnFor(start));
        expect(mac.loaded).toEqual([]);
        expect(mac.browser).toEqual([]);
    });

    it("goes on in the browser when the window does not work, and stays there", async () => {
        const mac = app();
        await mac.controller.providerPage(START);
        mac.native.end(null, "com.apple.AuthenticationServices 1 not associated with domain");
        await vi.waitFor(() => expect(mac.browser).toHaveLength(1));
        expect(mac.startedWith(mac.browser[0]!).get("redirect_uri")).toBe(APP_REDIRECT_URI);
        await mac.controller.providerPage(START);
        expect(mac.native.opened).toHaveLength(1);
        expect(mac.browser).toHaveLength(2);
    });

    it("uses the browser at once when the window will not open", async () => {
        const mac = app({ starts: false });
        await mac.controller.providerPage(START);
        expect(mac.startedWith(mac.browser[0]!).get("redirect_uri")).toBe(APP_REDIRECT_URI);
    });

    it.each([
        ["the server has it switched off", { offered: null }],
        ["the server is older and answers nothing", { offered: undefined }],
        ["the server names another address", { offered: "https://evil.example/oauth/app/return" }],
        ["this build or this macOS has no window", { session: null }],
    ])("uses the browser and the app's own address when %s", async (_why, options) => {
        const mac = app(options);
        await mac.controller.providerPage(START);
        expect(mac.native.opened).toEqual([]);
        expect(mac.startedWith(mac.browser[0]!).get("redirect_uri")).toBe(APP_REDIRECT_URI);
    });

    it("gives the page the https return for a connect too", async () => {
        const mac = app();
        const params = await mac.controller.beginConnect("google");
        expect(params.redirect_uri).toBe(MAC_RETURN_URI);
        expect(mac.controller.openConnect(`${api}/api/v2/oauth/app/google/start/?ticket=t`)).toBe(
            true
        );
        expect(mac.native.opened).toHaveLength(1);
        // A connect's link holds the https address: nothing to go on with, so it is pressed again.
        mac.native.end(null, "a failure");
        await vi.waitFor(() =>
            expect(mac.messages.at(-1)).toBe("Genos could not open your browser.")
        );
        expect(mac.browser).toEqual([]);
        expect((await mac.controller.beginConnect("google")).redirect_uri).toBe(APP_REDIRECT_URI);
    });
});

describe("the two return addresses", () => {
    it("are each read only as themselves", () => {
        const query = `code=${code}&state=${"s".repeat(20)}`;
        expect(parseAppReturn(`${MAC_RETURN_URI}?${query}`, MAC_RETURN_URI)).not.toBeNull();
        expect(parseAppReturn(`${MAC_RETURN_URI}?${query}`)).toBeNull();
        expect(parseAppReturn(`${MAC_RETURN_URI}/x?${query}`, MAC_RETURN_URI)).toBeNull();
        expect(parseAppReturn(`${APP_REDIRECT_URI}?${query}`, MAC_RETURN_URI)).toBeNull();
    });
});
