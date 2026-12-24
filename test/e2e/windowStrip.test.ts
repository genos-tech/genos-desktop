/**
 * The top of the Genos window on a Mac: no title bar, the window buttons in a strip that the page
 * draws. On a Mac this is the real thing (CI runs it there and keeps the pictures); on Linux the app
 * is made to believe it is on one, which shows all but the buttons and a real full screen.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";

import { WINDOW_STRIP_FRAME, WINDOW_STRIP_HEIGHT } from "../../src/shared/windowStrip.js";
import { startFakeSite } from "./fakeSite.js";
import { call, launch, newDataDir, pageFor } from "./launch.js";

const isMac = process.platform === "darwin";
const PRETEND = isMac ? [] : ["-r", "./test/e2e/pretendMac.cjs"];
const shots = process.env.GENOS_E2E_SHOTS;

let site: Awaited<ReturnType<typeof startFakeSite>>;
let app: ElectronApplication;

const start = (switches = PRETEND) => launch(site.origin, newDataDir(), {}, switches);

const stripOf = (page: Page) =>
    page.evaluate(() => {
        const style = getComputedStyle(document.body, "::before");
        return {
            marked: document.documentElement.hasAttribute("data-window-strip"),
            height: style.content === "none" ? "" : style.height,
            region: style.getPropertyValue("-webkit-app-region"),
        };
    });
const STRIP = { marked: true, height: `${WINDOW_STRIP_HEIGHT}px`, region: "drag" };

/** The whole screen, the only picture that has the window buttons in it. */
const picture = async (name: string) => {
    if (!isMac || !shots) return;
    mkdirSync(shots, { recursive: true });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    execFileSync("screencapture", ["-x", join(shots, `${name}.png`)]);
};

const theme = (source: "light" | "dark") =>
    app.evaluate(({ nativeTheme }, next) => void (nativeTheme.themeSource = next), source);

test.beforeEach(async () => {
    site = await startFakeSite();
});

test.afterEach(async () => {
    await app.close();
    site.close();
});

test("the Genos page is marked before it draws, and again on every new page", async () => {
    app = await start();
    const genos = await pageFor(app, "/workspace");
    expect(await stripOf(genos)).toEqual(STRIP);
    // What the page's own first script saw, before anything was drawn.
    expect(await genos.evaluate(() => (window as unknown as { early: boolean }).early)).toBe(true);
    await genos.reload();
    expect(await stripOf(genos)).toEqual(STRIP);
    // Frames inside the page are not the window.
    const frame = genos.frames().find((one) => one.url().endsWith("/embed"))!;
    expect(
        await frame.evaluate(() => document.documentElement.hasAttribute("data-window-strip"))
    ).toBe(false);

    for (const mode of ["light", "dark"] as const) {
        await theme(mode);
        await picture(`strip-page-${mode}`);
    }
});

test("the buttons are in the middle of the strip", async () => {
    test.skip(!isMac, "only a Mac has them");
    app = await start();
    await pageFor(app, "/workspace");
    const position = await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
            .find((window) => window.webContents.getURL().includes("/workspace"))!
            .getWindowButtonPosition()
    );
    expect(position).toEqual(WINDOW_STRIP_FRAME.trafficLightPosition);
});

test("a zoomed page keeps the strip at the size of the buttons", async () => {
    app = await start();
    const genos = await pageFor(app, "/workspace");
    const zoom = (factor: number) =>
        app.evaluate(
            ({ BrowserWindow }, next) =>
                BrowserWindow.getAllWindows()
                    .find((window) => window.webContents.getURL().includes("/workspace"))!
                    .webContents.setZoomFactor(next),
            factor
        );
    // In the page's own pixels, which are half as big at a zoom of 0.5.
    const height = async () => Math.round(parseFloat((await stripOf(genos)).height));
    await zoom(0.5);
    await expect.poll(height).toBe(WINDOW_STRIP_HEIGHT * 2);
    await picture("strip-zoomed-out");
    await genos.reload();
    await expect.poll(height).toBe(WINDOW_STRIP_HEIGHT * 2);
    await zoom(2);
    await expect.poll(height).toBe(WINDOW_STRIP_HEIGHT / 2);
    await zoom(1);
    await expect.poll(height).toBe(WINDOW_STRIP_HEIGHT);
});

test("in full screen the strip goes away, also for a page that opens there", async () => {
    app = await start();
    const genos = await pageFor(app, "/workspace");
    const fullScreen = (on: boolean) =>
        app.evaluate(
            ({ BrowserWindow }, [next, real]) => {
                const window = BrowserWindow.getAllWindows().find((one) =>
                    one.webContents.getURL().includes("/workspace")
                )!;
                if (real) return window.setFullScreen(next!);
                // Without a Mac: the same news, told by hand.
                window.isFullScreen = () => next!;
                window.emit(next ? "enter-full-screen" : "leave-full-screen");
            },
            [on, isMac]
        );
    const marked = async () => (await stripOf(genos)).marked;

    await fullScreen(true);
    await expect.poll(marked, { timeout: 15_000 }).toBe(false);
    expect(await genos.evaluate(() => document.documentElement.getAttribute("style") ?? "")).toBe(
        ""
    );
    await picture("strip-full-screen");
    await genos.reload();
    await expect.poll(marked).toBe(false);
    await fullScreen(false);
    await expect.poll(marked, { timeout: 15_000 }).toBe(true);
    await picture("strip-after-full-screen");
});

test("the app's own pages in that window have the strip, its other windows do not", async () => {
    site.versions.desktop = { minimum: "999.0.0" };
    app = await start();
    const update = await pageFor(app, "update.html");
    expect(await stripOf(update)).toEqual(STRIP);
    await picture("strip-update");
    await call(app, "openSettings");
    const settings = await pageFor(app, "settings.html");
    expect((await stripOf(settings)).marked).toBe(false);

    await app.close();
    site.close();
    app = await start();
    const offline = await pageFor(app, "offline.html");
    expect(await stripOf(offline)).toEqual(STRIP);
    await picture("strip-offline");
});

test("elsewhere the computer's own title bar stays, and no page is marked", async () => {
    test.skip(isMac, "for Linux and Windows");
    app = await start([]);
    const genos = await pageFor(app, "/workspace");
    expect(await stripOf(genos)).toMatchObject({ marked: false, height: "" });
});
