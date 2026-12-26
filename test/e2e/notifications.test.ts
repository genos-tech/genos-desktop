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

test("on Windows and Linux an unread number marks the icon by the clock and the taskbar", async () => {
    test.skip(process.platform === "darwin", "a Mac shows the number on the Dock");
    const site = await startFakeSite();
    const app = await launch(site.origin);
    const page = await pageFor(app, "/workspace");
    // What the app hands to the system, passed on to it and written down.
    await app.evaluate(({ Tray, BrowserWindow }) => {
        const seen = { tips: [] as string[], icons: 0, overlays: [] as [boolean, string][] };
        Object.assign(globalThis, { seen });
        const { setToolTip, setImage } = Tray.prototype;
        Tray.prototype.setToolTip = function (tip) {
            seen.tips.push(tip);
            setToolTip.call(this, tip);
        };
        Tray.prototype.setImage = function (image) {
            seen.icons++;
            setImage.call(this, image);
        };
        const overlay = BrowserWindow.prototype.setOverlayIcon;
        BrowserWindow.prototype.setOverlayIcon = function (image, words) {
            seen.overlays.push([!!image && !image.isEmpty(), words]);
            overlay?.call(this, image, words);
        };
    });
    type Seen = { tips: string[]; icons: number; overlays: [boolean, string][] };
    const seen = () => app.evaluate(() => (globalThis as unknown as { seen: Seen }).seen);
    const setUnread = (count: number) =>
        page.evaluate(
            (value) =>
                (window as unknown as { genosDesktop: Bridge }).genosDesktop.setUnread(value),
            count
        );

    // Ubuntu shows no tooltip: the menu says it too.
    const menu = () =>
        app.evaluate(
            () =>
                (
                    globalThis as unknown as { genosTest: { trayMenu(): { label?: string }[] } }
                ).genosTest.trayMenu()[0]!.label
        );
    await setUnread(3);
    await expect.poll(async () => (await seen()).tips).toEqual(["Genos: 3 unread"]);
    expect(await menu()).toBe("Open Genos (3 unread)");
    await setUnread(12);
    await expect.poll(async () => (await seen()).tips.at(-1)).toBe("Genos: 12 unread");
    // The dot was put there once, not again for the second number.
    expect((await seen()).icons).toBe(1);
    await setUnread(0);
    await expect.poll(async () => (await seen()).tips.at(-1)).toBe("Genos");
    expect((await seen()).icons).toBe(2);
    expect((await seen()).overlays).toEqual(
        process.platform === "win32"
            ? [
                  [true, "3 unread"],
                  [true, "12 unread"],
                  [false, ""],
              ]
            : []
    );

    await app.close();
    site.close();
});
