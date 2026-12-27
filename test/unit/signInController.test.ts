import { beforeEach, describe, expect, it, vi } from "vitest";

import { createAppSignIn } from "../../src/main/appSignIn.js";
import { createPageRequests } from "../../src/main/pageRequests.js";
import { APP_REDIRECT_URI, PRODUCTION_API_ORIGIN } from "../../src/main/security.js";
import {
    createSignInController,
    type Notice,
    type SignInQuestion,
} from "../../src/main/signInController.js";
import type { SignInAnswer } from "../../src/main/validate.js";

const api = PRODUCTION_API_ORIGIN;
const start = `${api}/api/v2/oauth/google/initiate/?intent=login&next=%2Fjointeam`;
const code = "c".repeat(43);

const setUp = () => {
    const opened: string[] = [];
    const browser = { opens: true };
    const notices: Notice[] = [];
    const loaded: string[] = [];
    const asked: SignInQuestion[] = [];
    const answers: (Omit<SignInAnswer, "id"> | null)[] = [];
    const unavailable = vi.fn();
    const show = vi.fn();
    const at = { path: null as string | null };
    let press: (button: number) => void = () => {};
    let count = 0;
    const flow = createAppSignIn({
        apiOrigin: api,
        open: (url) => (opened.push(url), browser.opens),
        random: () => `${++count}`.padEnd(43, "r"),
    });
    const controller = createSignInController({
        apiOrigin: api,
        flow,
        ask: async (question) => {
            asked.push(question);
            const answer = answers.shift();
            return answer ? { id: "1", ...answer } : null;
        },
        notify: (notice) => {
            notices.push(notice);
            return new Promise((resolve) => (press = resolve));
        },
        unavailable,
        load: (path) => loaded.push(path),
        show,
        currentPath: () => at.path,
    });
    const back = () =>
        `${APP_REDIRECT_URI}?code=${code}&state=${new URL(opened[0]!).searchParams.get("state")}`;
    return {
        controller,
        flow,
        opened,
        notices,
        loaded,
        asked,
        answers,
        unavailable,
        show,
        at,
        browser,
        back,
        press: (button: number) => press(button),
    };
};

let t: ReturnType<typeof setUp>;
beforeEach(() => (t = setUp()));

describe("a Google or GitHub button", () => {
    it("opens the browser when the server takes app sign-ins, and says where to go on", async () => {
        t.answers.push({ ok: true });
        await t.controller.providerPage(start);
        expect(t.asked).toEqual([{ step: "check" }]);
        expect(t.opened).toHaveLength(1);
        expect(t.notices.map((n) => n.message)).toEqual(["Finish signing in in your browser."]);
        expect(t.unavailable).not.toHaveBeenCalled();
    });

    it.each([
        ["the switch is off", { ok: false, reason: "off" }],
        ["someone is signed in", { ok: false, reason: "signed_in" }],
        ["the site does not know the question (older site)", null],
    ])("keeps today's note when %s", async (_what, answer) => {
        t.answers.push(answer);
        await t.controller.providerPage(start);
        expect(t.unavailable).toHaveBeenCalledOnce();
        expect(t.opened).toEqual([]);
    });

    it("says so when the server cannot be reached", async () => {
        t.answers.push({ ok: false, reason: "failed" });
        await t.controller.providerPage(start);
        expect(t.notices.map((n) => n.message)).toEqual(["Genos could not start the sign-in."]);
        expect(t.opened).toEqual([]);
    });

    it("keeps today's note for a provider page that is not a Genos sign-in start", async () => {
        await t.controller.providerPage("https://accounts.google.com/o/oauth2/v2/auth?x=1");
        await t.controller.providerPage("https://evil.example/api/v2/oauth/google/initiate/");
        expect(t.unavailable).toHaveBeenCalledTimes(2);
        expect(t.asked).toEqual([]);
    });

    it("opens the browser once for a double click", async () => {
        t.answers.push({ ok: true }, { ok: true });
        await Promise.all([t.controller.providerPage(start), t.controller.providerPage(start)]);
        expect(t.opened).toHaveLength(1);
    });

    it("opens the browser again when asked", async () => {
        t.answers.push({ ok: true });
        await t.controller.providerPage(start);
        t.press(1);
        await Promise.resolve();
        expect(t.opened).toHaveLength(2);
        expect(t.opened[1]).toBe(t.opened[0]);
    });
});

describe("coming back from the browser", () => {
    const signedIn = async () => {
        t.answers.push({ ok: true });
        await t.controller.providerPage(start);
    };

    it("has the page swap the code, goes on in Genos and says which account", async () => {
        await signedIn();
        t.answers.push({ ok: true, account: { name: "Ken", email: "ken@example.com" } });
        await t.controller.returned(t.back());
        expect(t.asked[1]).toEqual({
            step: "finish",
            kind: "login",
            code,
            codeVerifier: "1".padEnd(43, "r"),
            clientId: "desktop",
            redirectUri: APP_REDIRECT_URI,
        });
        expect(t.loaded).toEqual(["/oauth/success#next=%2Fjointeam"]);
        expect(t.show).toHaveBeenCalled();
        expect(t.notices[0]!.signal!.aborted).toBe(true);
        expect(t.notices[1]).toMatchObject({
            message: "Signed in to Genos as ken@example.com",
            detail: "Ken, with Google.",
        });
    });

    it("shows the site's own page for a refusal", async () => {
        await signedIn();
        t.answers.push({ ok: false, reason: "mfa_password_only" });
        await t.controller.returned(t.back());
        expect(t.loaded).toEqual(["/oauth/success?error=mfa_password_only"]);
    });

    it("says so when the page does not answer", async () => {
        await signedIn();
        t.answers.push(null);
        await t.controller.returned(t.back());
        expect(t.notices.at(-1)!.message).toBe("Genos could not confirm the sign-in.");
        expect(t.loaded).toEqual([]);
    });

    it("does nothing with an address that is not the answer to our start", async () => {
        await signedIn();
        await t.controller.returned(`${APP_REDIRECT_URI}?code=${code}&state=${"z".repeat(43)}`);
        await t.controller.returned("dev.genosai.desktop:/other");
        expect(t.asked).toHaveLength(1);
        expect(t.show).not.toHaveBeenCalled();
    });

    it("closes the wait after a cancel, and asks the page nothing", async () => {
        await signedIn();
        const state = new URL(t.opened[0]!).searchParams.get("state");
        await t.controller.returned(`${APP_REDIRECT_URI}?error=access_denied&state=${state}`);
        expect(t.asked).toHaveLength(1);
        expect(t.notices[0]!.signal!.aborted).toBe(true);
    });

    it("finishes a connect on the connections page", async () => {
        await t.controller.beginConnect("github");
        expect(t.controller.openConnect("https://evil.example/")).toBe(false);
        t.notices.length = 0;
        expect(t.controller.openConnect(`${api}/api/v2/oauth/app/github_app/start/?ticket=t`)).toBe(
            true
        );
        expect(t.notices[0]!.message).toBe("Finish connecting GitHub in your browser.");
        t.answers.push({ ok: true });
        await t.controller.returned(
            `${APP_REDIRECT_URI}?code=${code}&state=${"2".padEnd(43, "r")}`
        );
        expect(t.asked[0]).toMatchObject({ step: "finish", kind: "connect" });
        expect(t.loaded).toEqual(["/oauth/success#next=%2Fworkspace%2Fintegrations"]);
    });

    const connect = async () => {
        await t.controller.beginConnect("github");
        t.controller.openConnect(`${api}/api/v2/oauth/app/github/start/?ticket=t`);
        return `${APP_REDIRECT_URI}?code=${code}&state=${"2".padEnd(43, "r")}`;
    };

    it("stays on the page a connect was made from", async () => {
        const address = await connect();
        t.at.path = "/workspace/tasks/project/1/task/2?x=1";
        t.answers.push({ ok: true });
        await t.controller.returned(address);
        expect(t.loaded).toEqual([
            "/oauth/success#next=%2Fworkspace%2Ftasks%2Fproject%2F1%2Ftask%2F2%3Fx%3D1",
        ]);
    });

    it("speaks of a connection when a connect cannot be confirmed", async () => {
        const address = await connect();
        t.answers.push(null);
        await t.controller.returned(address);
        expect(t.notices.at(-1)!.message).toBe("Genos could not confirm the connection.");
    });

    it("says so when the link for a connect cannot be opened", async () => {
        t.browser.opens = false;
        await t.controller.beginConnect("google");
        const link = `${api}/api/v2/oauth/app/google/start/?ticket=t`;
        expect(t.controller.openConnect(link)).toBe(false);
        expect(t.notices.map((n) => n.message)).toEqual(["Genos could not open your browser."]);
    });

    it("says so when the answer comes too late", async () => {
        vi.useFakeTimers();
        await signedIn();
        vi.advanceTimersByTime(15 * 60 * 1000 + 1);
        await t.controller.returned(t.back());
        expect(t.asked).toHaveLength(1);
        expect(t.show).toHaveBeenCalled();
        expect(t.notices[0]!.signal!.aborted).toBe(true);
        expect(t.notices.at(-1)!.message).toBe("That took too long.");
        vi.useRealTimers();
    });
});

describe("a question to the page", () => {
    it("is answered once, by its id", async () => {
        const sent: { id: string }[] = [];
        const requests = createPageRequests<object, { id: string; ok: boolean }>({
            send: (question) => (sent.push(question), true),
            newId: () => "a",
        });
        const answer = requests.ask({}, 1000);
        requests.receive({ id: "other", ok: false });
        requests.receive({ id: "a", ok: true });
        await expect(answer).resolves.toEqual({ id: "a", ok: true });
    });

    it("has no answer when no page takes it, the page goes, or time runs out", async () => {
        vi.useFakeTimers();
        const requests = createPageRequests<object, { id: string }>({ send: () => false });
        await expect(requests.ask({}, 1000)).resolves.toBeNull();
        const other = createPageRequests<object, { id: string }>({ send: () => true });
        const lost = other.ask({}, 1000);
        other.lost();
        await expect(lost).resolves.toBeNull();
        const late = other.ask({}, 1000);
        vi.advanceTimersByTime(1001);
        await expect(late).resolves.toBeNull();
        vi.useRealTimers();
    });
});
