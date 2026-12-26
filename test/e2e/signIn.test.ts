/** A sign-in through the browser, with the browser and the server played by the test. */
import { createHash } from "node:crypto";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { launch, pageFor, recorded } from "./launch.js";

let site: Awaited<ReturnType<typeof startFakeSite>>;
let app: ElectronApplication;
let genos: Page;

test.beforeEach(async () => {
    site = await startFakeSite();
    app = await launch(site.origin);
    genos = await pageFor(app, "/workspace");
    // Every dialog is answered with its first button.
    await app.evaluate(({ dialog }) => {
        const record = (globalThis as unknown as { record: { dialogs: string[] } }).record;
        dialog.showMessageBox = (async (...args: unknown[]) => {
            record.dialogs.push((args[args.length - 1] as { message: string }).message);
            return { response: 0, checkboxChecked: false };
        }) as typeof dialog.showMessageBox;
    });
});

test.afterEach(async () => {
    await app.close();
    site.close();
});

const press = (id: string) => genos.evaluate((name) => document.getElementById(name)!.click(), id);

/** As macOS does it, or as a second start of the app on Windows and Linux does. */
const comeBack = (url: string, how: "open-url" | "second-instance" = "open-url") =>
    app.evaluate(
        ({ app: electron }, [address, way]) => {
            if (way === "open-url") {
                electron.emit("open-url", { preventDefault() {} }, address);
            } else {
                electron.emit("second-instance", {}, ["genos", address], "/", null);
            }
        },
        [url, how] as const
    );

const questions = () =>
    genos.evaluate(
        () => JSON.parse(sessionStorage.getItem("questions") ?? "[]") as Record<string, string>[]
    );

for (const how of ["open-url", "second-instance"] as const) {
    test(`a Google sign-in goes to the browser and comes back (${how})`, async () => {
        await genos.goto(`${site.origin}/workspace?signin`);
        await press("google");
        await expect.poll(async () => (await recorded(app)).external.length).toBe(1);
        const start = new URL((await recorded(app)).external[0]!);
        expect(start.pathname).toBe("/api/v2/oauth/app/google/start/");
        expect(start.searchParams.get("redirect_uri")).toBe("dev.genosai.desktop:/oauth");
        expect((await recorded(app)).dialogs).toEqual(["Finish signing in in your browser."]);
        expect(genos.url()).toBe(`${site.origin}/workspace?signin`);

        const code = "c".repeat(43);
        // Another state is somebody else's: nothing happens.
        await comeBack(`dev.genosai.desktop:/oauth?code=${code}&state=${"z".repeat(43)}`, how);
        await comeBack(
            `dev.genosai.desktop:/oauth?code=${code}&state=${start.searchParams.get("state")}`,
            how
        );
        await genos.waitForURL(`${site.origin}/oauth/success#next=%2Fjointeam`);
        const asked = await questions();
        expect(asked.map((question) => question.step)).toEqual(["check", "finish"]);
        expect(asked[1]).toMatchObject({ kind: "login", code, clientId: "desktop" });
        expect(createHash("sha256").update(asked[1]!.codeVerifier!).digest("base64url")).toBe(
            start.searchParams.get("code_challenge")
        );
        expect((await recorded(app)).dialogs.at(-1)).toBe("Signed in to Genos as ann@example.com");
    });
}

test("with the server's switch off, the button says what it said before", async () => {
    await genos.goto(`${site.origin}/workspace?signin`);
    await genos.evaluate(() => {
        (window as unknown as { signInAnswers: { check: object } }).signInAnswers.check = {
            ok: false,
            reason: "off",
        };
    });
    await press("google");
    await expect
        .poll(async () => (await recorded(app)).dialogs)
        .toEqual(["Google, GitHub and Apple sign-in are coming to the desktop app."]);
    expect((await recorded(app)).external).toEqual([]);
});

test("Connect Google opens the server's link, and only that", async () => {
    await genos.goto(`${site.origin}/workspace?signin`);
    const outcomes = await genos.evaluate(async (origin) => {
        type Bridge = {
            connectAccount(
                provider: string,
                request: (params: Record<string, string>) => Promise<string | null>
            ): Promise<string>;
        };
        const bridge = (window as unknown as { genosDesktop: Bridge }).genosDesktop;
        const foreign = await bridge.connectAccount("google", async () => "https://evil.example/");
        const off = await bridge.connectAccount("google", async () => null);
        let params: Record<string, string> = {};
        const good = await bridge.connectAccount("google", async (sent) => {
            params = sent;
            return `${origin}/api/v2/oauth/app/google/start/?ticket=t`;
        });
        let refused = false;
        await bridge.connectAccount("slack", async () => null).catch(() => (refused = true));
        return { foreign, off, good, params, refused };
    }, site.origin);
    expect(outcomes).toMatchObject({
        foreign: "failed",
        off: "unavailable",
        good: "opened",
        refused: true,
    });
    expect((await recorded(app)).dialogs).toContain("Genos could not open your browser.");
    expect(outcomes.params).toMatchObject({
        client_id: "desktop",
        redirect_uri: "dev.genosai.desktop:/oauth",
        code_challenge_method: "S256",
    });
    expect(Object.keys(outcomes.params)).not.toContain("code_verifier");
    await expect
        .poll(async () => (await recorded(app)).external)
        .toEqual([`${site.origin}/api/v2/oauth/app/google/start/?ticket=t`]);

    await comeBack(
        `dev.genosai.desktop:/oauth?code=${"c".repeat(43)}&state=${outcomes.params.state}`
    );
    // Back to the page the connect was made from.
    await genos.waitForURL(`${site.origin}/oauth/success#next=%2Fworkspace%3Fsignin`);
    expect((await questions()).at(-1)).toMatchObject({ step: "finish", kind: "connect" });
});
