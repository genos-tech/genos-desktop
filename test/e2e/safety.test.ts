import { expect, test, type ElectronApplication, type Page } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { launch, pageFor, recorded } from "./launch.js";

let site: Awaited<ReturnType<typeof startFakeSite>>;
let app: ElectronApplication;
let genos: Page;

test.beforeEach(async () => {
    site = await startFakeSite();
    // A pretend microphone and camera, so that a refusal is a refusal and not a missing device.
    app = await launch(site.origin, undefined, {}, ["--use-fake-device-for-media-stream"]);
    genos = await pageFor(app, "/workspace");
});

test.afterEach(async () => {
    await app.close();
    site.close();
});

test("every window is isolated and sandboxed, without Node", async () => {
    await pageFor(app, "capture.html");
    const windows = await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((window) => {
            const preferences = (
                window.webContents as unknown as {
                    getLastWebPreferences(): Record<string, unknown>;
                }
            ).getLastWebPreferences();
            return {
                contextIsolation: preferences.contextIsolation,
                sandbox: preferences.sandbox,
                nodeIntegration: preferences.nodeIntegration,
            };
        })
    );
    expect(windows.length).toBe(2);
    for (const preferences of windows) {
        expect(preferences).toEqual({
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
        });
    }
    for (const page of app.windows()) {
        expect(
            await page.evaluate(() => [
                typeof (globalThis as { require?: unknown }).require,
                typeof (globalThis as { process?: unknown }).process,
                typeof (globalThis as { module?: unknown }).module,
            ])
        ).toEqual(["undefined", "undefined", "undefined"]);
    }
});

test("the Genos page gets a few functions, and no frame or other page gets any", async () => {
    expect(
        await genos.evaluate(() =>
            Object.keys((window as unknown as { genosDesktop: object }).genosDesktop)
        )
    ).toEqual([
        "notify",
        "onOpen",
        "onSignIn",
        "connectAccount",
        "setUnread",
        "showWindow",
        "onCapture",
    ]);
    expect(await genos.evaluate(() => "genosLocal" in window)).toBe(false);

    const frames = genos.frames().filter((frame) => frame.url().endsWith("/embed"));
    expect(frames).toHaveLength(2);
    for (const frame of frames) {
        expect(await frame.evaluate(() => "genosDesktop" in window)).toBe(false);
    }

    // Another site, loaded into the same window by the app itself, gets nothing either.
    await app.evaluate(
        ({ BrowserWindow }, url) =>
            BrowserWindow.getAllWindows()
                .find((window) => window.webContents.getURL().includes("/workspace"))!
                .loadURL(url),
        `${site.otherSite}/landing`
    );
    // The test tool hears of the new page a moment after the app has loaded it.
    await genos.waitForURL(`${site.otherSite}/landing`);
    expect(await genos.evaluate(() => "genosDesktop" in window)).toBe(false);
});

test("a foreign link leaves the app and the app stays where it was", async () => {
    // Clicked from the page: Playwright's own click waits for a navigation that never happens.
    for (const id of ["foreign", "foreign-tab", "mail"]) {
        await genos.evaluate((name) => document.getElementById(name)!.click(), id);
    }
    await expect
        .poll(async () => (await recorded(app)).external)
        .toEqual([
            `${site.otherSite}/landing`,
            `${site.otherSite}/tab`,
            "mailto:someone@example.com",
        ]);
    expect(genos.url()).toBe(`${site.origin}/workspace`);
    expect(app.windows()).toHaveLength(2);
});

test("no page can start a program or open a window of its own", async () => {
    const opened = await genos.evaluate(() =>
        ["file:///etc/passwd", "vscode://open", "about:blank", "data:text/html,x"].map(
            (url) => window.open(url) === null
        )
    );
    expect(opened).toEqual([true, true, true, true]);
    await genos.evaluate(() => window.location.assign("vscode://open"));
    await genos.waitForTimeout(500);
    expect((await recorded(app)).external).toEqual([]);
    expect(genos.url()).toBe(`${site.origin}/workspace`);
    expect(app.windows()).toHaveLength(2);
});

test("a Google sign-in says it is coming instead of opening something broken", async () => {
    await genos.evaluate(() => document.getElementById("google")!.click());
    await expect
        .poll(async () => (await recorded(app)).dialogs)
        .toEqual(["Google and GitHub sign-in are coming to the desktop app."]);
    expect(genos.url()).toBe(`${site.origin}/workspace`);
    expect((await recorded(app)).external).toEqual([]);
});

test("permissions that are not listed are refused", async () => {
    const result = await genos.evaluate(async () => {
        const name = async (run: () => Promise<unknown>) => {
            try {
                await run();
                return "allowed";
            } catch (error) {
                return (error as Error).name;
            }
        };
        return {
            microphone: await name(() => navigator.mediaDevices.getUserMedia({ audio: true })),
            camera: await name(() => navigator.mediaDevices.getUserMedia({ video: true })),
            screen: await name(() => navigator.mediaDevices.getDisplayMedia()),
            location: await new Promise<number>((resolve) =>
                navigator.geolocation.getCurrentPosition(
                    () => resolve(0),
                    (error) => resolve(error.code),
                    { timeout: 5000 }
                )
            ),
            clipboardRead: await name(() => navigator.clipboard.readText()),
            notifications: Notification.permission,
            copy: await name(() => navigator.clipboard.writeText("copied")),
        };
    });
    expect(result).toMatchObject({
        microphone: "NotAllowedError",
        location: 1,
        clipboardRead: "NotAllowedError",
        notifications: "granted",
        copy: "allowed",
    });
    expect(result.camera).not.toBe("allowed");
    expect(result.screen).not.toBe("allowed");

    // The same request from an embedded page of another site.
    const embedded = genos.frames().find((frame) => frame.url() === `${site.otherSite}/embed`)!;
    expect(await embedded.evaluate(() => Notification.permission)).not.toBe("granted");
});
