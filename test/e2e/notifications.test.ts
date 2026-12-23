/** What the app does while its window is hidden: notifications, and the number on the Dock. */
import { expect, test } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { isShown, launch, pageFor } from "./launch.js";

type Bridge = { setUnread(count: unknown): void; showWindow(): void };

test("a hidden window can notify, be brought forward, and put a number on the Dock", async () => {
    const site = await startFakeSite();
    const app = await launch(site.origin);
    const page = await pageFor(app, "/workspace");
    await app.evaluate(({ app: electron }) => {
        const badges: number[] = [];
        Object.assign(globalThis, { badges });
        electron.setBadgeCount = (count) => (badges.push(count!), true);
    });
    const badges = () => app.evaluate(() => (globalThis as unknown as { badges: number[] }).badges);

    await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
            .find((window) => window.webContents.getURL().includes("/workspace"))!
            .close()
    );
    await expect.poll(() => isShown(app, "/workspace")).toBe(false);
    // The page learns it is hidden from Chromium, which the test tool overrides: not checked here.
    expect(await page.evaluate(() => Notification.permission)).toBe("granted");

    await page.evaluate(() => {
        const bridge = (window as unknown as { genosDesktop: Bridge }).genosDesktop;
        bridge.setUnread(3);
        for (const bad of [-1, 1.5, "4", 1e9]) {
            try {
                bridge.setUnread(bad);
            } catch {
                // Refused in the page already.
            }
        }
        bridge.setUnread(0);
    });
    await expect.poll(badges).toEqual([3, 0]);

    await page.evaluate(() =>
        (window as unknown as { genosDesktop: Bridge }).genosDesktop.showWindow()
    );
    await expect.poll(() => isShown(app, "/workspace")).toBe(true);

    // A new page starts from nothing: no number of an account that has left stays on the Dock.
    await page.evaluate(() =>
        (window as unknown as { genosDesktop: Bridge }).genosDesktop.setUnread(5)
    );
    await page.reload();
    await expect.poll(badges).toEqual([3, 0, 5, 0]);

    await app.close();
    site.close();
});
