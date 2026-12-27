/** The notification sound: chosen in the settings, and played with the app's notifications. */
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";

import { encodeWav } from "../../src/shared/wav.js";
import { startFakeSite } from "./fakeSite.js";
import { call, launch, newDataDir, pageFor } from "./launch.js";

type Raised = { title: string; silent: boolean; sound: string };
type Bridge = { notify(notification: object, onClick?: () => void): void };

const tone = (seconds: number) =>
    encodeWav(
        [Float32Array.from({ length: seconds * 44_100 }, (_, i) => Math.sin(i / 20) / 2)],
        44_100
    );

/**
 * As on a Mac, with what would be shown written down. The computer's own list of programs that
 * start at login is played too, so the window looks as it does there.
 */
const onMac = (app: ElectronApplication) =>
    app.evaluate(({ app: electron, Notification }) => {
        Object.defineProperty(process, "platform", { value: "darwin" });
        electron.getLoginItemSettings = () => ({ openAtLogin: false }) as never;
        const raised: unknown[] = [];
        const shown: Electron.Notification[] = [];
        Object.assign(globalThis, { raised, shown });
        Notification.prototype.show = function (this: Electron.Notification) {
            raised.push({
                title: this.title,
                silent: this.silent,
                sound: this.sound,
            });
            shown.push(this);
        };
    });

const raised = (app: ElectronApplication) =>
    app.evaluate(() => (globalThis as unknown as { raised: Raised[] }).raised);

/** The dialog the person would see: it answers with this file, or is cancelled. */
const picks = (app: ElectronApplication, file: string | null) =>
    app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = (async () => ({
            canceled: !path,
            filePaths: path ? [path] : [],
        })) as typeof dialog.showOpenDialog;
    }, file);

const openSettings = async (app: ElectronApplication): Promise<Page> => {
    await call(app, "openSettings");
    const settings = await pageFor(app, "settings.html");
    // Writes down each sound the window starts, with its length.
    await settings.evaluate(() => {
        const played: number[] = [];
        Object.assign(window, { played });
        AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode) {
            played.push(Math.round(this.buffer!.duration));
        };
    });
    await expect(settings.getByLabel("Sound")).toBeVisible();
    return settings;
};

const played = (settings: Page) =>
    settings.evaluate(() => (window as unknown as { played: number[] }).played);

const folders = () => ({
    sounds: join(mkdtempSync(join(tmpdir(), "genos-desktop-sounds-")), "Sounds"),
    files: mkdtempSync(join(tmpdir(), "genos-desktop-files-")),
});

const start = async (origin: string, dataDir: string, sounds: string) => {
    const app = await launch(origin, dataDir, { GENOS_DESKTOP_SOUNDS_DIR: sounds });
    await onMac(app);
    return app;
};

const notify = (page: Page, notification: object) =>
    page.evaluate(
        (given) => (window as unknown as { genosDesktop: Bridge }).genosDesktop.notify(given),
        notification
    );

test("a built-in sound is chosen, heard once, played by notifications and kept", async () => {
    const site = await startFakeSite();
    const dataDir = newDataDir();
    const { sounds } = folders();
    let app = await start(site.origin, dataDir, sounds);

    let settings = await openSettings(app);
    const list = () => settings.getByLabel("Sound");
    await expect(list()).toHaveValue("genos-rise");
    await list().selectOption({ label: "Chime" });
    await expect(settings.getByRole("status")).toHaveText("✓ Saved");
    await expect.poll(() => played(settings)).toEqual([1]);
    await app.close();

    app = await start(site.origin, dataDir, sounds);
    settings = await openSettings(app);
    await expect(list()).toHaveValue("chime");

    const page = await pageFor(app, "/workspace");
    await page.evaluate(() => {
        Object.assign(window, { clicked: 0 });
        (window as unknown as { genosDesktop: Bridge }).genosDesktop.notify(
            { title: "Ann", body: "Hi", tag: "one", icon: "/avatar.png" },
            () => ((window as unknown as { clicked: number }).clicked += 1)
        );
    });
    await expect
        .poll(() => raised(app))
        .toEqual([{ title: "Ann", silent: false, sound: "classic-chime.wav" }]);
    // Another right after: shown, without a second sound.
    await notify(page, { title: "Ben" });
    await expect
        .poll(async () => (await raised(app)).at(-1))
        .toMatchObject({ title: "Ben", silent: true });

    await app.evaluate(() =>
        (globalThis as unknown as { shown: Electron.Notification[] }).shown[0]!.emit("click")
    );
    await expect
        .poll(() => page.evaluate(() => (window as unknown as { clicked: number }).clicked))
        .toBe(1);
    expect(existsSync(sounds)).toBe(false);
    await app.close();
    site.close();
});

test("who never chose gets the Genos sound, in the list and with notifications", async () => {
    const site = await startFakeSite();
    const app = await start(site.origin, newDataDir(), folders().sounds);
    const settings = await openSettings(app);
    await expect(settings.getByLabel("Sound").locator("option:checked")).toHaveText("Genos Rise");
    await notify(await pageFor(app, "/workspace"), { title: "first" });
    await expect
        .poll(() => raised(app))
        .toMatchObject([{ title: "first", silent: false, sound: "genos-rise.wav" }]);
    await app.close();
    site.close();
});

test("no sound, the normal sound, and notifications switched off", async () => {
    const site = await startFakeSite();
    const { sounds } = folders();
    const app = await start(site.origin, newDataDir(), sounds);
    const settings = await openSettings(app);
    const list = settings.getByLabel("Sound");
    const page = await pageFor(app, "/workspace");

    await list.selectOption({ label: "No sound" });
    await expect(settings.getByRole("status")).toHaveText("✓ Saved");
    await notify(page, { title: "quiet" });
    await expect.poll(() => raised(app)).toMatchObject([{ title: "quiet", silent: true }]);
    expect(await played(settings)).toEqual([]);

    // The normal sound is heard through a test notification.
    await list.selectOption({ label: "Mac's normal sound" });
    await expect.poll(async () => (await raised(app)).at(-1)).toMatchObject({ silent: false });
    await expect.poll(async () => (await raised(app)).length).toBe(2);
    await notify(page, { title: "normal" });
    await expect
        .poll(async () => (await raised(app)).at(-1))
        .toMatchObject({ title: "normal", silent: false, sound: "" });

    // Switched off: nothing is raised, so nothing is heard.
    await settings.getByLabel("Show notifications").uncheck();
    await expect(settings.getByRole("status")).toHaveText("✓ Saved");
    await list.selectOption({ label: "Drop" });
    await list.selectOption({ label: "Mac's normal sound" });
    await expect(settings.getByRole("status")).toHaveText("✓ Saved. Notifications are off.");
    await notify(page, { title: "off" });
    await page.waitForTimeout(500);
    expect(await raised(app)).toHaveLength(3);
    await app.close();
    site.close();
});

test("an own file: refused when it cannot be a sound, kept when it can, missing later", async () => {
    const site = await startFakeSite();
    const dataDir = newDataDir();
    const { sounds, files } = folders();
    const file = (name: string, bytes: Uint8Array | string) => {
        writeFileSync(join(files, name), bytes);
        return join(files, name);
    };
    let app = await start(site.origin, dataDir, sounds);
    let settings = await openSettings(app);
    const list = () => settings.getByLabel("Sound");
    const status = () => settings.getByRole("status");
    const choose = async (path: string | null) => {
        await picks(app, path);
        await list().selectOption({ label: "Choose a file…" });
    };
    await list().selectOption({ label: "Knock" });
    await expect(status()).toHaveText("✓ Saved");

    for (const [path, message] of [
        [file("long.wav", tone(11)), "Too long: 10 seconds at most. Nothing changed."],
        [file("words.mp3", "not audio"), "This file cannot be read as sound. Nothing changed."],
        [
            file("big.wav", new Uint8Array(6 * 1024 * 1024)),
            "Too large: 5 MB at most. Nothing changed.",
        ],
        [join(files, "gone.wav"), "This file cannot be read as sound. Nothing changed."],
    ] as const) {
        await choose(path);
        await expect(status()).toHaveText(message);
        await expect(list()).toHaveValue("knock");
    }
    await choose(null);
    await expect(list()).toHaveValue("knock");
    expect(existsSync(sounds)).toBe(false);

    await choose(file("My bell.wav", tone(2)));
    await expect(status()).toHaveText("✓ Saved");
    await expect(list()).toHaveValue("own");
    await expect(list().locator("option:checked")).toHaveText("Your file: My bell.wav");
    await expect.poll(async () => (await played(settings)).at(-1)).toBe(2);
    const [copy] = readdirSync(sounds);
    expect(copy).toMatch(/^Genos-notification-[0-9a-f]{8}\.wav$/);

    // The chosen file itself may go; the app has its own copy.
    rmSync(join(files, "My bell.wav"));
    await app.close();
    app = await start(site.origin, dataDir, sounds);
    await notify(await pageFor(app, "/workspace"), { title: "mine" });
    await expect
        .poll(() => raised(app))
        .toMatchObject([{ title: "mine", silent: false, sound: copy }]);
    await app.close();

    // The app's copy is lost: the normal sound, and the settings say so.
    rmSync(join(dataDir, "notification-sound.wav"));
    app = await start(site.origin, dataDir, sounds);
    await notify(await pageFor(app, "/workspace"), { title: "after" });
    await expect
        .poll(() => raised(app))
        .toMatchObject([{ title: "after", silent: false, sound: "" }]);
    settings = await openSettings(app);
    await expect(status()).toHaveText("Your sound file is missing. The normal sound plays.");
    await list().selectOption({ label: "Chime" });
    await expect.poll(() => readdirSync(sounds)).toEqual([]);
    await app.close();
    site.close();
});

test("the sender's picture goes with a notification, when its host lets the page read it", async () => {
    const site = await startFakeSite();
    const app = await start(site.origin, newDataDir(), folders().sounds);
    const page = await pageFor(app, "/workspace");
    await app.evaluate(({ ipcMain }) => {
        const pictures: (string | undefined)[] = [];
        Object.assign(globalThis, { pictures });
        ipcMain.on("site:notify", (_event, given: { icon?: string }) =>
            pictures.push(given.icon?.slice(0, 22))
        );
    });
    const pictures = () =>
        app.evaluate(() => (globalThis as unknown as { pictures: string[] }).pictures);

    await notify(page, { title: "Ann", icon: `${site.otherSite}/avatar.png` });
    await expect.poll(pictures).toEqual(["data:image/png;base64,"]);
    await notify(page, { title: "Ben", icon: `${site.otherSite}/avatar.png?closed` });
    await expect.poll(pictures).toEqual(["data:image/png;base64,", undefined]);
    // One whose picture is slow is still raised before the next one.
    await notify(page, { title: "Slow", icon: `${site.otherSite}/avatar.png?slow` });
    await notify(page, { title: "Fast" });
    await expect
        .poll(async () => (await raised(app)).map(({ title }) => title).slice(2))
        .toEqual(["Slow", "Fast"]);
    // Without its picture, the notification is still raised.
    expect((await raised(app)).map(({ title }) => title).slice(0, 2)).toEqual(["Ann", "Ben"]);
    await app.close();
    site.close();
});

test("on another computer there is no sound row", async () => {
    const site = await startFakeSite();
    const app = await launch(site.origin);
    await app.evaluate(() => Object.defineProperty(process, "platform", { value: "linux" }));
    await call(app, "openSettings");
    const settings = await pageFor(app, "settings.html");
    await expect(settings.getByLabel("Show notifications")).toBeChecked();
    await expect(settings.getByLabel("Sound")).toBeHidden();
    await app.close();
    site.close();
});
