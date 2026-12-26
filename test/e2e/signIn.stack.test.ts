/**
 * The whole sign-in through the browser against a Genos running on this computer, with the
 * server's app sign-in switched on and stand-ins for Google and GitHub that agree at once.
 * Never against the public Genos.
 *
 * Skipped unless GENOS_E2E_SIGNIN (the local web address) and GENOS_E2E_API (the local API
 * address) are set. With GENOS_E2E_SWITCH=off it checks a server with the switch off instead.
 * With SHOTS=<folder> it also writes screenshots.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
    chromium,
    expect,
    test,
    type Browser,
    type ElectronApplication,
    type Page,
} from "@playwright/test";

import { launch, pageFor, recorded } from "./launch.js";

const env = process.env;
const STACK = env.GENOS_E2E_SIGNIN ?? "";
const SERVER = env.GENOS_E2E_API ?? "";
const SHOTS = env.SHOTS;
const OFF = env.GENOS_E2E_SWITCH === "off";

test.skip(!STACK || !SERVER, "needs a local Genos stack with stand-in providers");
test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

let app: ElectronApplication;
let genos: Page;
let browser: Browser;

/** A fresh app, as on a computer that never signed in. */
const start = async () => {
    app = await launch(STACK, undefined, { GENOS_DESKTOP_API_URL: SERVER });
    genos = await pageFor(app, new URL(STACK).host);
    await app.evaluate(({ dialog }) => {
        const record = (globalThis as unknown as { record: { dialogs: string[] } }).record;
        dialog.showMessageBox = (async (...args: unknown[]) => {
            record.dialogs.push((args[args.length - 1] as { message: string }).message);
            return { response: 0, checkboxChecked: false };
        }) as typeof dialog.showMessageBox;
    });
};

const shoot = async (page: Page, name: string, scheme: "light" | "dark") => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    if (page === genos) {
        await app.evaluate(
            ({ nativeTheme }, value) => void (nativeTheme.themeSource = value as "light" | "dark"),
            scheme
        );
    } else {
        await page.emulateMedia({ colorScheme: scheme });
    }
    await page.waitForTimeout(600);
    writeFileSync(join(SHOTS, `${name}-${scheme}.png`), await page.screenshot());
};

const click = (name: string) =>
    genos
        .getByRole("button", { name, exact: true })
        .evaluate((button) => (button as HTMLButtonElement).click());

const opened = async (count: number) => {
    await expect.poll(async () => (await recorded(app)).external.length).toBe(count);
    return (await recorded(app)).external[count - 1]!;
};

/**
 * What the person does in their normal browser: the provider agrees, the Genos page asks, and
 * Continue answers the app's own address.
 */
const agreeInBrowser = async (url: string, shot?: string) => {
    const context = await browser.newContext({ viewport: { width: 900, height: 700 } });
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForURL(/\/oauth\/app/);
    await page.getByRole("button", { name: "Continue" }).waitFor();
    if (shot) {
        await shoot(page, shot, "light");
        await shoot(page, shot, "dark");
    }
    const decision = page.waitForResponse((response) => response.url().includes("/decision/"));
    await page.getByRole("button", { name: "Continue" }).click();
    const back = ((await (await decision).json()) as { url: string }).url;
    await context.close();
    return back;
};

const comeBack = (url: string) =>
    app.evaluate(
        ({ app: electron }, address) =>
            void electron.emit("open-url", { preventDefault() {} }, address),
        url
    );

test.beforeAll(async () => {
    browser = await chromium.launch();
});
test.afterAll(async () => {
    await browser?.close();
});
test.afterEach(async () => {
    await app?.close();
});

test("with the switch off, the buttons say what they said before", async () => {
    test.skip(!OFF, "needs GENOS_E2E_SWITCH=off");
    await start();
    await genos.goto(`${STACK}/signin?lang=en`);
    await click("Continue with Google");
    await expect
        .poll(async () => (await recorded(app)).dialogs)
        .toEqual(["Google, GitHub and Apple sign-in are coming to the desktop app."]);
    expect((await recorded(app)).external).toEqual([]);
});

for (const provider of ["Google", "GitHub"] as const) {
    const email = `robin.${provider.toLowerCase()}@example.com`;

    test(`${provider}: a new account, then signing in again`, async () => {
        test.skip(OFF, "the switch is off");
        await start();
        await genos.goto(`${STACK}/signup?lang=en`);
        // The label's links lie over the box.
        await genos.getByRole("checkbox").evaluate((box) => (box as HTMLInputElement).click());
        await click(`Continue with ${provider}`);
        const url = await opened(1);
        expect(url).toContain(`${SERVER}/api/v2/oauth/app/${provider.toLowerCase()}/start/?`);
        await shoot(genos, `app-waiting-${provider.toLowerCase()}`, "light");
        await comeBack(await agreeInBrowser(url, `browser-ask-${provider.toLowerCase()}`));
        await genos.waitForURL(/\/jointeam/, { timeout: 60_000 });
        expect((await recorded(app)).dialogs).toEqual([
            "Finish signing in in your browser.",
            `Signed in to Genos as ${email}`,
        ]);
        await shoot(genos, `app-signed-in-${provider.toLowerCase()}`, "light");
        await app.close();

        // The same person on another computer, from the sign-in page.
        await start();
        await genos.goto(`${STACK}/signin?lang=en`);
        await click(`Continue with ${provider}`);
        await comeBack(await agreeInBrowser(await opened(1)));
        await genos.waitForURL(/\/jointeam/, { timeout: 60_000 });
        expect((await recorded(app)).dialogs.at(-1)).toBe(`Signed in to Genos as ${email}`);
    });
}

test("Connect GitHub from a signed-in app", async () => {
    test.skip(OFF, "the switch is off");
    await start();
    await genos.goto(`${STACK}/signin?lang=en`);
    await click("Continue with Google");
    await comeBack(await agreeInBrowser(await opened(1)));
    await genos.waitForURL(/\/jointeam/, { timeout: 60_000 });

    // A new account comes with a workspace of its own.
    await genos
        .getByText("Robin Google's workspace")
        .evaluate((team) => (team as HTMLElement).click());
    await genos.waitForURL(/\/workspace/, { timeout: 60_000 });
    await genos.goto(`${STACK}/workspace/integrations?lang=en`);
    // Google is connected already, so the one "Connect" button is GitHub's.
    await click("Connect");
    const link = await opened(2);
    expect(link).toContain(`${SERVER}/api/v2/oauth/app/github/start/?ticket=`);
    await comeBack(await agreeInBrowser(link, "browser-connect-github"));
    await genos.waitForURL(/\/workspace\/integrations/, { timeout: 60_000 });
    await expect(genos.getByText("robin.work@example.com").first()).toBeVisible({
        timeout: 30_000,
    });
    await shoot(genos, "app-connected-github", "light");
});
