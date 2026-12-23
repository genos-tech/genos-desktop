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

    // A crash of the page must not be a way back in.
    await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
            .find((window) => window.webContents.getURL().includes("update.html"))!
            .webContents.forcefullyCrashRenderer()
    );
    await expect
        .poll(
            () =>
                app.evaluate(({ BrowserWindow }) =>
                    BrowserWindow.getAllWindows()
                        .filter((window) => !window.webContents.isCrashed())
                        .map((window) => window.webContents.getURL())
                ),
            { timeout: 15_000 }
        )
        .toContain("genos-app://app/update.html");

    await app.close();
    site.close();
});
