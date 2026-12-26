/** The settings window: notifications off and on, and starting with the computer. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { call, launch, newDataDir, pageFor } from "./launch.js";

test("notifications can be switched off, and stay off after a restart", async () => {
    const site = await startFakeSite();
    const dataDir = newDataDir();
    let app = await launch(site.origin, dataDir);
    const permission = async () =>
        (await pageFor(app, "/workspace")).evaluate(() => Notification.permission);
    expect(await permission()).toBe("granted");

    await call(app, "openSettings");
    let settings = await pageFor(app, "settings.html");
    const box = () => settings.getByLabel("Show notifications");
    await expect(box()).toBeChecked();
    await box().uncheck();
    await expect(settings.getByRole("status")).toHaveText("✓ Saved");
    await expect.poll(permission).not.toBe("granted");
    await app.close();

    app = await launch(site.origin, dataDir);
    expect(await permission()).not.toBe("granted");
    await call(app, "openSettings");
    settings = await pageFor(app, "settings.html");
    await expect(box()).not.toBeChecked();
    await box().check();
    await expect.poll(permission).toBe("granted");
    await app.close();
    site.close();
});

test("starting at login is asked of the computer, and shown as it answers", async () => {
    const site = await startFakeSite();
    const app = await launch(site.origin);
    // As on a Mac, with the computer's own list played by the test.
    await app.evaluate(({ app: electron }) => {
        Object.defineProperty(process, "platform", { value: "darwin" });
        let open = false;
        const asked: boolean[] = [];
        Object.assign(globalThis, { asked });
        electron.getLoginItemSettings = () => ({ openAtLogin: open }) as never;
        electron.setLoginItemSettings = (next) => {
            asked.push(next.openAtLogin!);
            open = next.openAtLogin!;
        };
    });

    await call(app, "openSettings");
    const settings = await pageFor(app, "settings.html");
    const box = settings.getByLabel("Start Genos when you log in");
    await expect(box).not.toBeChecked();
    await box.check();
    await expect(settings.getByRole("status")).toHaveText("✓ Saved");
    await box.uncheck();
    await expect(box).not.toBeChecked();
    expect(await app.evaluate(() => (globalThis as unknown as { asked: boolean[] }).asked)).toEqual(
        [true, false]
    );
    await app.close();
    site.close();
});

test("on Windows, starting at login goes into the system's own list and comes out again", async () => {
    // It writes to the computer's list, so only on a build machine that is thrown away.
    test.skip(process.platform !== "win32" || !process.env.CI, "for CI's Windows machine");
    const site = await startFakeSite();
    const app = await launch(site.origin);
    const open = async () => {
        await call(app, "openSettings");
        return pageFor(app, "settings.html");
    };
    const box = (page: Awaited<ReturnType<typeof open>>) =>
        page.getByLabel("Start Genos when you log in");

    let settings = await open();
    await expect(box(settings)).not.toBeChecked();
    await box(settings).check();
    await expect(settings.getByRole("status")).toHaveText("✓ Saved");
    // Asked of the system again, by a new Settings window.
    // Closed as the window's own button does it, and gone before the next one is asked for.
    await app.evaluate(
        ({ BrowserWindow }) =>
            new Promise<void>((done) => {
                const window = BrowserWindow.getAllWindows().find((one) =>
                    one.webContents.getURL().includes("settings.html")
                )!;
                window.once("closed", () => done());
                window.close();
            })
    );
    await expect
        .poll(() => app.windows().some((page) => page.url().includes("settings.html")))
        .toBe(false);
    settings = await open();
    await expect(box(settings)).toBeChecked();
    await box(settings).uncheck();
    await expect(box(settings)).not.toBeChecked();
    await app.close();
    site.close();
});

test("on Linux, starting at login is a file in the autostart folder", async () => {
    test.skip(process.platform !== "linux", "Linux has no list of its own to ask");
    const site = await startFakeSite();
    const config = newDataDir();
    const file = join(config, "autostart", "dev.genosai.desktop.desktop");
    const open = async (app: Awaited<ReturnType<typeof launch>>) => {
        await call(app, "openSettings");
        const settings = await pageFor(app, "settings.html");
        return { settings, box: settings.getByLabel("Start Genos when you log in") };
    };
    let app = await launch(site.origin, newDataDir(), { XDG_CONFIG_HOME: config });
    const first = await open(app);
    await expect(first.box).not.toBeChecked();
    await first.box.check();
    await expect(first.settings.getByRole("status")).toHaveText("✓ Saved");
    // It starts this build unseen.
    expect(readFileSync(file, "utf8")).toMatch(/^Exec="[^"]+" "[^"]+" "--hidden"$/m);
    await app.close();

    app = await launch(site.origin, newDataDir(), { XDG_CONFIG_HOME: config });
    const { box } = await open(app);
    await expect(box).toBeChecked();
    await box.uncheck();
    await expect(box).not.toBeChecked();
    expect(existsSync(file)).toBe(false);
    await app.close();
    site.close();
});
