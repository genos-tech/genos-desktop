/** The trackpad swipe goes where History > Back and Forward go. The Mac's event is played here. */
import { expect, test, type ElectronApplication } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { launch, pageFor } from "./launch.js";

let site: Awaited<ReturnType<typeof startFakeSite>>;
let app: ElectronApplication;

test.beforeEach(async () => {
    site = await startFakeSite();
});

test.afterEach(async () => {
    await app.close();
    site.close();
});

const swipe = (direction: string) =>
    app.evaluate(({ BrowserWindow }, way) => {
        const window = BrowserWindow.getAllWindows().find((w) =>
            w.webContents.getURL().startsWith("http")
        )!;
        window.emit("swipe", {}, way);
    }, direction);

test("a swipe goes back and forward, and nowhere when there is nowhere to go", async () => {
    app = await launch(site.origin);
    const page = await pageFor(app, "/workspace");
    await swipe("left");
    await swipe("right");
    // The page moves by itself, as the real one does with its router.
    await page.evaluate(() => history.pushState(null, "", "/workspace/tasks"));

    await swipe("up");
    await swipe("down");
    await swipe("left");
    await expect.poll(() => page.url()).toBe(`${site.origin}/workspace`);
    await swipe("right");
    await expect.poll(() => page.url()).toBe(`${site.origin}/workspace/tasks`);
});

test("after the server was down, no swipe leads to the app's offline page", async () => {
    site.down.status = 503;
    app = await launch(site.origin);
    const offline = await pageFor(app, "offline.html");
    delete site.down.status;
    await offline.click("#retry");
    await expect(offline.locator("h1")).toHaveText("Workspace");

    await swipe("left");
    await swipe("right");
    await offline.waitForTimeout(500);
    expect(offline.url()).toBe(`${site.origin}/workspace`);
});
