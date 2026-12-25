/**
 * What the app hands to the computer itself on Windows and Linux: a notification. Whether the
 * system then draws it (Do Not Disturb, the person's settings) only a person can see.
 */
import { expect, test } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { launch, pageFor } from "./launch.js";

test("a notification of the page is taken by the system", async () => {
    test.skip(!process.env.GENOS_E2E_NOTIFICATIONS, "needs a system that takes notifications");
    const site = await startFakeSite();
    const app = await launch(site.origin);
    let output = "";
    app.process().stdout?.on("data", (data) => (output += data));
    const page = await pageFor(app, "/workspace");
    await page.evaluate(() =>
        (
            window as unknown as { genosDesktop: { notify(notification: object): void } }
        ).genosDesktop.notify({ id: "system-check", title: "Genos", body: "A test" })
    );
    await expect.poll(() => output, { timeout: 15_000 }).toContain("notification-shown");
    expect(output).not.toContain("notification-failed");
    await app.close();
    site.close();
});
