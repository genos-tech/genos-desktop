/** The server is up, but answers with its own error page: the app shows its own page instead. */
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";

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

/** The addresses Back and Forward go through. */
const history = () =>
    app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
            .find((window) =>
                /^(http|genos-app:\/\/app\/offline)/.test(window.webContents.getURL())
            )!
            .webContents.navigationHistory.getAllEntries()
            .map((entry) => entry.url)
    );

const cannotBeReached = async (page: Page) => {
    await expect(page.locator("h1")).toHaveText("Genos can’t be reached");
    await expect(page.locator("#why")).toHaveText(
        "Genos is having trouble. This page tries again by itself."
    );
};

const comesBack = async (page: Page) => {
    delete site.down.status;
    await page.click("#retry");
    await expect(page.locator("h1")).toHaveText("Workspace");
    expect(page.url()).toBe(`${site.origin}/workspace`);
    await expect.poll(history).toEqual([`${site.origin}/workspace`]);
};

for (const status of [500, 502, 503, 504, 522]) {
    test(`an answer of ${status} shows the app's own page, and Genos returns`, async () => {
        site.down.status = status;
        app = await launch(site.origin);
        const page = await pageFor(app, "offline.html");
        await cannotBeReached(page);

        // Each try that fails says so, and leaves nothing behind.
        for (let i = 0; i < 3; i++) {
            const asked = site.seen.asked.filter((url) => url === "/workspace").length;
            await page.click("#retry");
            await expect
                .poll(() => site.seen.asked.filter((url) => url === "/workspace").length)
                .toBe(asked + 1);
            await expect(page.locator("#status")).toHaveText(/^Still not back at .+\.$/);
            await cannotBeReached(page);
        }
        // It stays: no loop of loads between the two pages.
        const asked = site.seen.asked.length;
        await page.waitForTimeout(2000);
        expect(site.seen.asked.length).toBe(asked);
        expect((await history()).filter((url) => url.startsWith("http"))).toEqual([]);

        await comesBack(page);
        // The server's page was never on the screen.
        expect(site.seen.drawn).toBe(0);
    });
}

test("the same when the site's service worker passes the answer on", async () => {
    app = await launch(site.origin);
    const page = await pageFor(app, "/workspace");
    await page.evaluate(async () => {
        await navigator.serviceWorker.register("/sw.js");
        if (!navigator.serviceWorker.controller) {
            await new Promise((done) =>
                navigator.serviceWorker.addEventListener("controllerchange", done)
            );
        }
    });
    site.down.status = 503;
    await page.evaluate(() => setTimeout(() => window.location.reload(), 0));
    await cannotBeReached(page);
    await page.click("#retry");
    await expect(page.locator("#status")).toHaveText(/^Still not back at .+\.$/);
    await comesBack(page);
    expect(site.seen.drawn).toBe(0);
});

test("an error page that is not the server being down stays", async () => {
    site.down.status = 404;
    app = await launch(site.origin);
    const page = await pageFor(app, "/workspace");
    await expect(page.locator("h1")).toHaveText("The server's own error page");
    // It was drawn, so the check above that the others were not would notice.
    await expect.poll(() => site.seen.drawn).toBe(1);
});

test("a failed request of a loaded page changes nothing", async () => {
    app = await launch(site.origin);
    const page = await pageFor(app, "/workspace");
    site.down.status = 503;
    const statuses = await page.evaluate(async () => {
        const answer = await fetch("/api/v2/anything/");
        const frame = document.createElement("iframe");
        const loaded = new Promise((done) => frame.addEventListener("load", done));
        frame.src = "/embed";
        document.body.append(frame);
        await loaded;
        return answer.status;
    });
    expect(statuses).toBe(503);
    await page.waitForTimeout(1000);
    await expect(page.locator("h1")).toHaveText("Workspace");
});
