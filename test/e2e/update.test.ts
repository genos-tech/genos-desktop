/** An app older than the server takes shows "Update Genos", and nothing else. */
import { expect, test } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { call, launch, pageFor } from "./launch.js";

test("too old: Update Genos, until the server takes this version again", async () => {
    const site = await startFakeSite();
    site.versions.desktop = { minimum: "999.0.0" };
    const app = await launch(site.origin);
    const page = await pageFor(app, "update.html");
    await expect(page.getByRole("heading", { name: "Update Genos" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();

    // Back must not lead into Genos.
    await expect
        .poll(() =>
            app.evaluate(({ BrowserWindow }) =>
                BrowserWindow.getAllWindows()
                    .find((window) => window.webContents.getURL().includes("update.html"))!
                    .webContents.navigationHistory.canGoBack()
            )
        )
        .toBe(false);

    // A link and quick capture lead here too.
    await app.evaluate(
        ({ app: electron }) =>
            void electron.emit(
                "open-url",
                { preventDefault() {} },
                "dev.genosai.desktop:/open?path=%2Fworkspace%2Fnotes"
            )
    );
    await call(app, "openCapture");
    await page.waitForTimeout(500);
    expect(page.url()).toContain("update.html");

    await page.getByRole("button", { name: "Check again" }).click();
    await expect(page.getByRole("status")).toContainText("Still needed");

    site.versions.desktop = { minimum: "0.0.1" };
    await page.getByRole("button", { name: "Check again" }).click();
    await page.waitForURL(`${site.origin}/workspace`);

    await app.close();
    site.close();
});

test("a crash of the page is not a way back in", async () => {
    const site = await startFakeSite();
    site.versions.desktop = { minimum: "999.0.0" };
    const app = await launch(site.origin);
    await pageFor(app, "update.html");

    // The event is raised by hand: a page really crashed under Playwright can hang the test run.
    const reloaded = await app.evaluate(
        ({ BrowserWindow }) =>
            new Promise<string>((resolve) => {
                const { webContents } = BrowserWindow.getAllWindows().find((window) =>
                    window.webContents.getURL().includes("update.html")
                )!;
                webContents.once("did-finish-load", () => resolve(webContents.getURL()));
                webContents.emit("render-process-gone", {}, { reason: "crashed" });
            })
    );
    expect(reloaded).toBe("genos-app://app/update.html");

    await app.close();
    site.close();
});

// A test of its own: after a navigation the app stops, Playwright waits for it for ever.
test("too old: the button opens the download page in the browser", async () => {
    const site = await startFakeSite();
    site.versions.desktop = { minimum: "999.0.0" };
    const app = await launch(site.origin);
    const page = await pageFor(app, "update.html");
    await app.evaluate(({ shell }) => {
        const opened: string[] = [];
        Object.assign(globalThis, { opened });
        shell.openExternal = async (url) => void opened.push(url);
    });

    // Sent as an event, so that the click does not wait for that navigation.
    await page.getByRole("button", { name: "Download the new version" }).dispatchEvent("click");
    await expect
        .poll(() => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened))
        .toEqual([`${site.origin}/download`]);
    // The page stays, and says where the download page went.
    await expect
        .poll(() =>
            app.evaluate(({ BrowserWindow }) =>
                BrowserWindow.getAllWindows()
                    .find((window) => window.webContents.getURL().includes("update.html"))!
                    .webContents.executeJavaScript(
                        "`${location.href} ${document.querySelector('#status').textContent}`"
                    )
            )
        )
        .toBe("genos-app://app/update.html The download page opens in your browser.");

    await app.close();
    site.close();
});
