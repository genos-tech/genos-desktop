/**
 * The real app against a whole Genos running on this computer (never the public one): sign in,
 * restart, images, live chat, notes, quick capture, links, permissions and a lost network.
 *
 * Skipped unless these are set: GENOS_E2E_STACK (the local web address), GENOS_E2E_EMAIL,
 * GENOS_E2E_MATE_EMAIL (a second person in the same team), GENOS_E2E_PASSWORD, GENOS_E2E_TEAM.
 * With SHOTS=<folder> it also writes screenshots.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
    chromium,
    expect,
    test,
    type Browser,
    type ElectronApplication,
    type Page,
} from "@playwright/test";

import { call, launch, newDataDir, pageFor, recorded } from "./launch.js";

const env = process.env;
const STACK = env.GENOS_E2E_STACK ?? "";
const HOST = STACK ? new URL(STACK).hostname : "";
const SHOTS = env.SHOTS;
const run = `${Date.now() % 100000}`;

test.skip(!STACK, "needs a local Genos stack");
test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

const dataDir = newDataDir();
let app: ElectronApplication;
let genos: Page;
let mateBrowser: Browser;
let mate: Page;

const signIn = async (page: Page, email: string) => {
    await page.getByPlaceholder("Enter your email").fill(email);
    await page.getByPlaceholder("Enter your password").fill(env.GENOS_E2E_PASSWORD!);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await page.getByText(env.GENOS_E2E_TEAM!, { exact: true }).first().click();
    await page.waitForURL(/\/workspace/, { timeout: 60_000 });
};

/**
 * Quits for a restart. The web app's service worker is removed first: with Playwright attached, a
 * stored one does not start again and the load never ends (without Playwright it does). The
 * sign-in is a cookie and is not touched.
 */
const quit = async () => {
    await app.evaluate(({ session }) =>
        session.fromPartition("persist:genos").clearStorageData({ storages: ["serviceworkers"] })
    );
    await app.close();
};

const start = async () => {
    app = await launch(STACK, dataDir);
    genos = await pageFor(app, HOST);
};

/** The left rail. The pointer is moved away after, so that no tooltip covers the next click. */
const rail = async (page: Page, name: string) => {
    await page.mouse.move(900, 400);
    await page.getByText(name, { exact: true }).first().click();
    await page.mouse.move(900, 400);
};

const openChatWith = async (page: Page, name: string) => {
    await rail(page, "Chats");
    await page.waitForTimeout(1500);
    await page.getByText(name).first().click();
    await page.locator('.bn-editor[contenteditable="true"]').last().waitFor();
    await page.waitForTimeout(1500);
};

const send = async (page: Page, text: string) => {
    const composer = page.locator('.bn-editor[contenteditable="true"]').last();
    await composer.click();
    await page.keyboard.type(text);
    await page.getByRole("button", { name: "Send message" }).last().click();
};

const shoot = async (page: Page, name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};

/** The whole screen, with window frames and menus, as the person would see it. */
const shootScreen = async (name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    const data = await app.evaluate(async ({ desktopCapturer }) => {
        const [screen] = await desktopCapturer.getSources({
            types: ["screen"],
            thumbnailSize: { width: 1600, height: 1000 },
        });
        return screen!.thumbnail.toPNG().toString("base64");
    });
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, "base64"));
};

const theme = (source: "light" | "dark") =>
    app.evaluate(
        ({ nativeTheme }, value) => void (nativeTheme.themeSource = value as "light" | "dark"),
        source
    );

const openCapture = async () => {
    await call(app, "openCapture");
    const capture = await pageFor(app, "capture.html");
    await capture.waitForTimeout(300);
    return capture;
};

test.beforeAll(async () => {
    mateBrowser = await chromium.launch();
    mate = await mateBrowser.newPage({ viewport: { width: 1280, height: 800 } });
    await mate.goto(`${STACK}/signin?lang=en`);
    await signIn(mate, env.GENOS_E2E_MATE_EMAIL!);
    await mate.waitForTimeout(3000);
});

test.afterAll(async () => {
    await mateBrowser?.close();
    await app?.close();
});

test("password sign-in works and lasts after a restart", async () => {
    await start();
    await genos.getByPlaceholder("Enter your email").waitFor();

    // Clicked from inside the page: Playwright would wait for the navigation the app stops.
    const google = genos.getByRole("button", { name: "Continue with Google" });
    await google.evaluate((button) => (button as HTMLButtonElement).click());
    await expect
        .poll(async () => (await recorded(app)).dialogs)
        .toEqual(["Google, GitHub and Apple sign-in are coming to the desktop app."]);
    expect((await recorded(app)).external).toEqual([]);

    // The page is where it was and still takes typing. (Playwright goes on waiting for the
    // navigation that was stopped, so this part asks the page and the app directly.)
    await genos.waitForTimeout(1000);
    await genos.evaluate(() =>
        document.querySelector<HTMLInputElement>('input[placeholder="Enter your email"]')!.focus()
    );
    await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
            .find((window) => window.isVisible())!
            .webContents.insertText("still@usable.test")
    );
    await expect
        .poll(() => genos.evaluate(() => (document.activeElement as HTMLInputElement).value))
        .toBe("still@usable.test");
    await shootScreen("signin-after-google-screen");
    await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
            .find((window) => window.isVisible())!
            .webContents.reload()
    );
    await genos.waitForLoadState("load");

    await signIn(genos, env.GENOS_E2E_EMAIL!);
    await genos.waitForTimeout(3000);
    await quit();

    await start();
    await genos.waitForURL(/\/workspace/, { timeout: 60_000 });
    await genos.getByText("Chats", { exact: true }).first().waitFor();
    await genos.waitForTimeout(3000);
    expect(genos.url()).not.toContain("/signin");
    await expect(genos.getByPlaceholder("Enter your password")).toHaveCount(0);
});

test("a chat message and a private image arrive live", async () => {
    await openChatWith(genos, "Alice Chen");
    await openChatWith(mate, "Sam Taylor");

    await send(mate, `Live hello ${run}`);
    await expect(genos.getByText(`Live hello ${run}`).first()).toBeVisible({ timeout: 20_000 });

    await mate.locator('input[type="file"]').last().setInputFiles(resolve("assets/logo.png"));
    await mate.waitForTimeout(1500);
    // Attaching may send the file by itself; if it waits in the composer, send it.
    const button = mate.getByRole("button", { name: "Send message" }).last();
    if (await button.isEnabled()) await button.click();
    await expect
        .poll(
            () =>
                genos.evaluate(() =>
                    [...document.images]
                        .filter((image) => image.complete && image.naturalWidth === 256)
                        .map((image) => new URL(image.src, location.href).protocol)
                ),
            { timeout: 30_000 }
        )
        .not.toEqual([]);
    await shoot(genos, "window-light");
    await shootScreen("window-screen-light");
});

test("a link in a message opens in the normal browser", async () => {
    await send(mate, `See https://example.com/desktop-${run} now`);
    const link = genos.getByRole("link", { name: `https://example.com/desktop-${run}` }).first();
    await expect(link).toBeVisible({ timeout: 20_000 });
    const before = genos.url();
    await link.click();
    await expect
        .poll(async () => (await recorded(app)).external)
        .toContain(`https://example.com/desktop-${run}`);
    expect(genos.url()).toBe(before);
});

test("a permission that is not listed is refused", async () => {
    const result = await genos.evaluate(async () => ({
        location: await new Promise<number>((done) =>
            navigator.geolocation.getCurrentPosition(
                () => done(0),
                (error) => done(error.code),
                { timeout: 5000 }
            )
        ),
        notifications: Notification.permission,
    }));
    expect(result).toEqual({ location: 1, notifications: "granted" });
});

test("a notification from the hidden window: what happens today", async () => {
    await genos.evaluate(() => {
        const seen: string[] = [];
        const Real = window.Notification;
        const Spy = function (title: string, options?: NotificationOptions) {
            seen.push(`${title}: ${options?.body ?? ""}`);
            return new Real(title, options);
        } as unknown as typeof Notification;
        Object.defineProperty(Spy, "permission", { get: () => Real.permission });
        Spy.requestPermission = Real.requestPermission.bind(Real);
        Object.assign(window, { Notification: Spy, seenNotifications: seen });
    });
    await rail(genos, "Tasks");
    await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().forEach((window) => window.hide())
    );
    // Playwright keeps a page "visible" whatever the window does, so the page is told the same
    // thing it is told when the window is hidden.
    await genos.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { get: () => "hidden" });
        Object.defineProperty(document, "hidden", { get: () => true });
        document.hasFocus = () => false;
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await genos.waitForTimeout(1000);
    await send(mate, `While you are away ${run}`);
    await genos.waitForTimeout(6000);
    const state = await genos.evaluate(() => ({
        permission: Notification.permission,
        hasPushManager: "PushManager" in window,
        title: document.title,
        notifications: (window as unknown as { seenNotifications: string[] }).seenNotifications,
    }));
    // Written down, not asserted: a notification is not promised by this version.
    console.log("hidden window:", JSON.stringify(state));
    await call(app, "showSite");
    await genos.reload();
    await genos.getByText("Tasks", { exact: true }).first().waitFor();
});

test("a note can be written and is still there after a reload", async () => {
    await rail(genos, "Notes");
    await genos.getByRole("button", { name: "New My Note", exact: true }).first().click();
    const editor = genos.locator('.bn-editor[contenteditable="true"]').last();
    await editor.waitFor();
    await genos.waitForTimeout(2000);
    await editor.click();
    await genos.keyboard.type(`Written in the desktop app ${run}`);
    await genos.waitForTimeout(6000);
    await genos.reload();
    await expect(genos.getByText(`Written in the desktop app ${run}`).first()).toBeVisible({
        timeout: 30_000,
    });
});

test("quick capture saves a to-do and a note to Genos", async () => {
    await genos.waitForTimeout(3000);
    let capture = await openCapture();
    await theme("light");
    await capture.fill("#text", `Water the plants ${run}`);
    await shoot(capture, "capture-light");
    await capture.press("#text", "Enter");
    await expect(capture.locator("#status")).toHaveText("✓ Saved to your to-dos");
    await shoot(capture, "capture-saved-light");

    await rail(genos, "To-Do");
    await expect(genos.getByText(`Water the plants ${run}`).first()).toBeVisible({
        timeout: 20_000,
    });
    await shoot(genos, "todo-after-capture");
    await genos.keyboard.press("Escape");

    capture = await openCapture();
    await capture.click('[data-kind="note"]');
    await capture.fill("#text", `Captured note ${run}\nSecond line`);
    await capture.press("#text", "Enter");
    await expect(capture.locator("#status")).toHaveText("✓ Saved to My Notes");

    await genos.goto(`${STACK}/workspace/notes`);
    await genos.getByPlaceholder("Filter notes").fill(`Captured note ${run}`);
    await genos.getByText(`Captured note ${run}`).first().click();
    await expect(genos.getByText("Second line").first()).toBeVisible({ timeout: 20_000 });
});

test("quick capture keeps the text when saving fails", async () => {
    await genos.waitForTimeout(3000);
    await app.context().setOffline(true);
    const capture = await openCapture();
    await capture.click('[data-kind="todo"]');
    await capture.fill("#text", `Not lost ${run}`);
    await capture.press("#text", "Enter");
    await expect(capture.locator("#status")).toContainText("Your text is kept.");
    console.log("offline capture:", await capture.locator("#status").textContent());
    await expect(capture.locator("#text")).toHaveValue(`Not lost ${run}`);
    await shoot(capture, "capture-failed-light");
    await theme("dark");
    await capture.waitForTimeout(300);
    await shoot(capture, "capture-failed-dark");
    await theme("light");
    await app.context().setOffline(false);
    await capture.press("#text", "Enter");
    await expect(capture.locator("#status")).toHaveText("✓ Saved to your to-dos");
});

test("without a network after signing in", async () => {
    await genos.goto(`${STACK}/workspace/genos`);
    await genos.waitForTimeout(4000);
    await app.context().setOffline(true);
    await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
            .find((window) => window.isVisible())!
            .webContents.reload()
    );
    await genos.waitForTimeout(8000);
    console.log(
        "offline after sign-in:",
        genos.url(),
        (await genos.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 300)
    );
    await shoot(genos, "offline-signed-in-light");
    expect((await genos.locator("body").innerText()).trim()).not.toBe("");
    await app.context().setOffline(false);
});

test("screenshots of the app's own screens", async () => {
    test.skip(!SHOTS, "screenshots were not asked for");
    await genos.goto(`${STACK}/workspace/genos`);
    await genos.waitForTimeout(4000);
    for (const mode of ["light", "dark"] as const) {
        await theme(mode);
        await genos.waitForTimeout(1500);
        await shoot(genos, `window-home-${mode}`);

        const capture = await openCapture();
        await capture.click('[data-kind="todo"]');
        await capture.fill("#text", "Send the meeting notes to Alice");
        await shoot(capture, `capture-${mode}`);
        await capture.fill("#text", "");
        await capture.press("#text", "Escape");

        await call(app, "openSettings");
        const settings = await pageFor(app, "settings.html");
        await settings.waitForTimeout(500);
        await shoot(settings, `shortcut-${mode}`);
        await settings.close();

        // The menu under the icon, drawn over the app window (Linux has no menu bar to click here).
        await call(app, "showSite");
        await app.evaluate(({ BrowserWindow, Menu }) => {
            const items = (
                globalThis as unknown as {
                    genosTest: { trayMenu(): Electron.MenuItemConstructorOptions[] };
                }
            ).genosTest.trayMenu();
            const menu = Menu.buildFromTemplate(items);
            Object.assign(globalThis, { shownMenu: menu });
            menu.popup({ window: BrowserWindow.getFocusedWindow() ?? undefined, x: 40, y: 40 });
        });
        await genos.waitForTimeout(1000);
        await shootScreen(`menu-${mode}`);
        await app.evaluate(() =>
            (globalThis as unknown as { shownMenu: Electron.Menu }).shownMenu.closePopup()
        );
    }

    await theme("light");
    await app.close();
    app = await launch("http://127.0.0.1:9");
    const offline = await pageFor(app, "offline.html");
    for (const mode of ["light", "dark"] as const) {
        await theme(mode);
        await offline.waitForTimeout(500);
        await shoot(offline, `no-network-${mode}`);
    }
});
