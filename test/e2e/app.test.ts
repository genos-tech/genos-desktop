import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { call, isShown, launch, newDataDir, pageFor, recorded } from "./launch.js";

let site: Awaited<ReturnType<typeof startFakeSite>>;
let app: ElectronApplication;
let genos: Page;

const start = async (dataDir?: string, env?: Record<string, string>) => {
    app = await launch(site.origin, dataDir, env);
    genos = await pageFor(app, "/workspace");
};

const openCapture = async () => {
    await call(app, "openCapture");
    const capture = await pageFor(app, "capture.html");
    await expect.poll(() => isShown(app, "capture.html")).toBe(true);
    return capture;
};

const captures = () =>
    genos.evaluate(() => (window as unknown as { captures: unknown[] }).captures);
const answer = (value: unknown) =>
    genos.evaluate((next) => ((window as unknown as { answer: unknown }).answer = next), value);

test.beforeEach(async () => {
    site = await startFakeSite();
});

test.afterEach(async () => {
    await app.close();
    site.close();
});

test("quick capture saves a to-do and a note, and says so", async () => {
    await start();
    const capture = await openCapture();
    await capture.fill("#text", "Buy milk");
    await capture.press("#text", "Enter");
    await expect(capture.locator("#status")).toHaveText("✓ Saved to your to-dos");
    await expect.poll(() => isShown(app, "capture.html")).toBe(false);

    await openCapture();
    await expect(capture.locator("#text")).toHaveValue("");
    await capture.click('[data-kind="note"]');
    await capture.fill("#text", "An idea\nwith a second line");
    await capture.click("#save");
    await expect(capture.locator("#status")).toHaveText("✓ Saved to My Notes");
    expect(await captures()).toEqual([
        { kind: "todo", text: "Buy milk" },
        { kind: "note", text: "An idea\nwith a second line" },
    ]);
});

test("a failed save says so and keeps the text, also after a restart", async () => {
    const dataDir = newDataDir();
    await start(dataDir);
    let capture = await openCapture();
    await answer({ ok: false, reason: "offline" });
    await capture.fill("#text", "Do not lose me");
    await capture.press("#text", "Enter");
    await expect(capture.locator("#status")).toHaveText(
        "Not saved. No connection. Your text is kept."
    );
    await expect(capture.locator("#text")).toHaveValue("Do not lose me");

    await app.close();
    await start(dataDir);
    capture = await openCapture();
    await expect(capture.locator("#text")).toHaveValue("Do not lose me");
});

test("says what to do when Genos is not ready, and when no answer comes", async () => {
    await start(undefined, { GENOS_DESKTOP_CAPTURE_TIMEOUT_MS: "1000" });
    const capture = await openCapture();
    await answer("never");
    await capture.fill("#text", "Slow");
    await capture.press("#text", "Enter");
    await expect(capture.locator("#status")).toContainText("No answer.");

    // Signed out: the page takes its handler away.
    await genos.evaluate(() => (window as unknown as { stop(): void }).stop());
    await capture.press("#text", "Enter");
    await expect(capture.locator("#status")).toHaveText(
        "Not saved. Open Genos and sign in. Your text is kept."
    );
    await expect(capture.locator("#open")).toBeVisible();
    await expect(capture.locator("#text")).toHaveValue("Slow");
});

test("Enter that ends a Japanese word does not save", async () => {
    await start();
    const capture = await openCapture();
    await capture.fill("#text", "かい");
    await capture.evaluate(() =>
        document
            .querySelector("#text")!
            .dispatchEvent(
                new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true })
            )
    );
    await capture.waitForTimeout(300);
    expect(await captures()).toEqual([]);
    await expect(capture.locator("#text")).toHaveValue("かい");
});

test("Escape closes quick capture and keeps the text", async () => {
    await start();
    const capture = await openCapture();
    await capture.fill("#text", "Later");
    await capture.press("#text", "Escape");
    await expect.poll(() => isShown(app, "capture.html")).toBe(false);
    await openCapture();
    await expect(capture.locator("#text")).toHaveValue("Later");
});

test("closing the window leaves the app running, and quit ends it", async () => {
    await start();
    await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
            .find((window) => window.webContents.getURL().includes("/workspace"))!
            .close()
    );
    await expect.poll(() => isShown(app, "/workspace")).toBe(false);
    // The page is still alive behind it: a quick capture can still be saved.
    const capture = await openCapture();
    await capture.fill("#text", "With the window closed");
    await capture.press("#text", "Enter");
    await expect(capture.locator("#status")).toHaveText("✓ Saved to your to-dos");

    await call(app, "showSite");
    await expect.poll(() => isShown(app, "/workspace")).toBe(true);

    const closed = app.waitForEvent("close");
    await app.evaluate(({ app: electron }) => void setTimeout(() => electron.quit(), 100));
    await closed;
});

// As the app writes them: Windows has its own.
const defaultKeys = process.platform === "win32" ? "Ctrl+Shift+Alt+G" : "Ctrl+Alt+G";

test("the shortcut can be changed, and says when the keys are taken", async () => {
    await start();
    await call(app, "openSettings");
    const settings = await pageFor(app, "settings.html");
    await expect(settings.locator("#keys")).toHaveText(defaultKeys);

    await settings.click("#change");
    await settings.keyboard.press("Control+Alt+J");
    await expect(settings.locator("#status")).toHaveText("✓ Saved");
    await expect(settings.locator("#keys")).toHaveText("Ctrl+Alt+J");

    // Another program takes a combination first.
    await app.evaluate(({ globalShortcut }) => globalShortcut.register("Control+Alt+K", () => {}));
    await settings.click("#change");
    await settings.keyboard.press("Control+Alt+K");
    await expect(settings.locator("#status")).toHaveText(
        "Another program already uses these keys. Your old keys are kept."
    );
    await expect(settings.locator("#keys")).toHaveText("Ctrl+Alt+J");

    await settings.click("#reset");
    await expect(settings.locator("#keys")).toHaveText(defaultKeys);
});

test("the keys open quick capture from outside the app", async () => {
    const onWindows = process.platform === "win32";
    test.skip(!onWindows && !process.env.GENOS_E2E_XDOTOOL, "needs xdotool and an X screen");
    await start();
    await pageFor(app, "capture.html");
    await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().forEach((window) => window.hide())
    );
    if (onWindows) {
        // Ctrl+Shift+Alt+G, typed by the system's own scripting host.
        const keys = "(New-Object -ComObject WScript.Shell).SendKeys('^+%g')";
        execFileSync("powershell", ["-NoProfile", "-Command", keys]);
    } else {
        execFileSync("xdotool", ["key", "ctrl+alt+g"]);
    }
    await expect.poll(() => isShown(app, "capture.html")).toBe(true);
});

test("without a network there is a message, not an empty window", async () => {
    const offline = await startFakeSite();
    offline.close();
    app = await launch(offline.origin);
    const page = await pageFor(app, "offline.html");
    await expect(page.locator("h1")).toHaveText("Genos can’t be reached");
    await expect(page.locator("#why")).toHaveText(
        "Check your network. This page tries again by itself."
    );
    await page.click("#retry");
    await expect(page.locator("#status")).toHaveText(/^Still no connection at .+\.$/);
    const capture = await openCapture();
    await capture.fill("#text", "No network here");
    await capture.press("#text", "Enter");
    await expect(capture.locator("#status")).toHaveText(
        "Not saved. No connection. Your text is kept."
    );
    expect((await recorded(app)).external).toEqual([]);

    // The network comes back: the button returns to Genos.
    const back = createServer((_request, response) => {
        response.setHeader("content-type", "text/html");
        response.end("<!doctype html><h1>Back</h1>");
    });
    await new Promise<void>((done) =>
        back.listen(Number(new URL(offline.origin).port), "127.0.0.1", done)
    );
    try {
        await page.click("#retry");
        await expect(page.locator("h1")).toHaveText("Back");
        expect(page.url()).toBe(`${offline.origin}/workspace`);
        // Back does not return to the no-network page.
        await expect
            .poll(() =>
                app.evaluate(({ BrowserWindow }) =>
                    BrowserWindow.getAllWindows()
                        .find((window) => window.webContents.getURL().startsWith("http"))!
                        .webContents.navigationHistory.getAllEntries()
                        .filter((entry) => entry.url.startsWith("genos-app:"))
                )
            )
            .toEqual([]);
    } finally {
        back.closeAllConnections();
        back.close();
    }
});

test("a window appears even when the site does not answer", async () => {
    const silent = await startFakeSite({ silent: true });
    app = await launch(silent.origin);
    try {
        await expect
            .poll(
                () =>
                    app.evaluate(({ BrowserWindow }) =>
                        BrowserWindow.getAllWindows().some((window) => window.isVisible())
                    ),
                { timeout: 15_000 }
            )
            .toBe(true);
    } finally {
        silent.close();
    }
});

test("quick capture still saves after links that leave the app", async () => {
    await start();
    // Clicked from inside the page: Playwright would wait for the navigation the app stops.
    await genos.evaluate(() => document.querySelector<HTMLElement>("#foreign")!.click());
    await genos.evaluate(() => document.querySelector<HTMLElement>("#google")!.click());
    await genos.evaluate(
        () => void window.open("/api/v2/oauth/github/initiate/?intent=login", "_blank")
    );
    await expect.poll(async () => (await recorded(app)).external.length).toBe(1);
    const capture = await openCapture();
    await capture.fill("#text", "Still works");
    await capture.press("#text", "Enter");
    await expect(capture.locator("#status")).toHaveText("✓ Saved to your to-dos");
    expect(await captures()).toEqual([{ kind: "todo", text: "Still works" }]);
});

test("quick capture asked for as its page finishes loading still opens", async () => {
    await start();
    await pageFor(app, "capture.html");
    // The one instant where the page has loaded and the window still counts as loading.
    await app.evaluate(({ BrowserWindow }) => {
        const { webContents } = BrowserWindow.getAllWindows().find((window) =>
            window.webContents.getURL().includes("capture.html")
        )!;
        const test = (globalThis as unknown as { genosTest: { openCapture(): void } }).genosTest;
        webContents.once("did-finish-load", () => test.openCapture());
        webContents.reload();
    });
    await expect.poll(() => isShown(app, "capture.html")).toBe(true);
});
