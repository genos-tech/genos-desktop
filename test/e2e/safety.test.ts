import { expect, test, type ElectronApplication, type Frame, type Page } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { call, launch, newDataDir, pageFor, recorded } from "./launch.js";

let site: Awaited<ReturnType<typeof startFakeSite>>;
let app: ElectronApplication;
let genos: Page;

test.beforeEach(async () => {
    site = await startFakeSite();
    // A pretend microphone and camera, so that a refusal is a refusal and not a missing device.
    app = await launch(site.origin, undefined, {}, ["--use-fake-device-for-media-stream"]);
    genos = await pageFor(app, "/workspace");
});

test.afterEach(async () => {
    await app.close();
    site.close();
});

test("every window is isolated and sandboxed, without Node", async () => {
    await pageFor(app, "capture.html");
    const windows = await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((window) => {
            const preferences = (
                window.webContents as unknown as {
                    getLastWebPreferences(): Record<string, unknown>;
                }
            ).getLastWebPreferences();
            return {
                contextIsolation: preferences.contextIsolation,
                sandbox: preferences.sandbox,
                nodeIntegration: preferences.nodeIntegration,
            };
        })
    );
    expect(windows.length).toBe(2);
    for (const preferences of windows) {
        expect(preferences).toEqual({
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
        });
    }
    for (const page of app.windows()) {
        expect(
            await page.evaluate(() => [
                typeof (globalThis as { require?: unknown }).require,
                typeof (globalThis as { process?: unknown }).process,
                typeof (globalThis as { module?: unknown }).module,
            ])
        ).toEqual(["undefined", "undefined", "undefined"]);
    }
});

test("the Genos page gets a few functions, and no frame or other page gets any", async () => {
    expect(
        await genos.evaluate(() =>
            Object.keys((window as unknown as { genosDesktop: object }).genosDesktop)
        )
    ).toEqual([
        "passkeys",
        "notify",
        "onOpen",
        "onSignIn",
        "connectAccount",
        "setUnread",
        "showWindow",
        "onCapture",
    ]);
    expect(await genos.evaluate(() => "genosLocal" in window)).toBe(false);

    const frames = genos.frames().filter((frame) => frame.url().endsWith("/embed"));
    expect(frames).toHaveLength(2);
    for (const frame of frames) {
        expect(await frame.evaluate(() => "genosDesktop" in window)).toBe(false);
    }

    // Another site, loaded into the same window by the app itself, gets nothing either.
    await app.evaluate(
        ({ BrowserWindow }, url) =>
            BrowserWindow.getAllWindows()
                .find((window) => window.webContents.getURL().includes("/workspace"))!
                .loadURL(url),
        `${site.otherSite}/landing`
    );
    // The test tool hears of the new page a moment after the app has loaded it.
    await genos.waitForURL(`${site.otherSite}/landing`);
    expect(await genos.evaluate(() => "genosDesktop" in window)).toBe(false);
});

test("a foreign link leaves the app and the app stays where it was", async () => {
    // Clicked from the page: Playwright's own click waits for a navigation that never happens.
    for (const id of ["foreign", "foreign-tab", "mail"]) {
        await genos.evaluate((name) => document.getElementById(name)!.click(), id);
    }
    await expect
        .poll(async () => (await recorded(app)).external)
        .toEqual([
            `${site.otherSite}/landing`,
            `${site.otherSite}/tab`,
            "mailto:someone@example.com",
        ]);
    expect(genos.url()).toBe(`${site.origin}/workspace`);
    expect(app.windows()).toHaveLength(2);
});

test("no page can start a program or open a window of its own", async () => {
    const opened = await genos.evaluate(() =>
        ["file:///etc/passwd", "vscode://open", "about:blank", "data:text/html,x"].map(
            (url) => window.open(url) === null
        )
    );
    expect(opened).toEqual([true, true, true, true]);
    await genos.evaluate(() => window.location.assign("vscode://open"));
    await genos.waitForTimeout(500);
    expect((await recorded(app)).external).toEqual([]);
    expect(genos.url()).toBe(`${site.origin}/workspace`);
    expect(app.windows()).toHaveLength(2);
});

test("a Google sign-in says it is coming instead of opening something broken", async () => {
    await genos.evaluate(() => document.getElementById("google")!.click());
    await expect
        .poll(async () => (await recorded(app)).dialogs)
        .toEqual(["Google, GitHub and Apple sign-in are coming to the desktop app."]);
    expect(genos.url()).toBe(`${site.origin}/workspace`);
    expect((await recorded(app)).external).toEqual([]);
});

/** What a page or frame gets when it asks for the microphone, the camera and the screen. */
const askForMedia = (frame: Page | Frame) =>
    frame.evaluate(async () => {
        const name = async (run: () => Promise<MediaStream>) => {
            try {
                (await run()).getTracks().forEach((track) => track.stop());
                return "allowed";
            } catch {
                return "refused";
            }
        };
        return {
            microphone: await name(() => navigator.mediaDevices.getUserMedia({ audio: true })),
            camera: await name(() => navigator.mediaDevices.getUserMedia({ video: true })),
            screen: await name(() => navigator.mediaDevices.getDisplayMedia()),
        };
    });

const nothing = { microphone: "refused", camera: "refused", screen: "refused" };

/** The person's answer to "share your screen?": the first button shares the first screen. */
const answerScreenQuestion = (response: number) =>
    app.evaluate(({ dialog }, button) => {
        dialog.showMessageBox = (async (...args: unknown[]) => {
            const { message } = args[args.length - 1] as { message: string };
            (globalThis as unknown as { record: { dialogs: string[] } }).record.dialogs.push(
                message
            );
            return { response: button, checkboxChecked: false };
        }) as typeof dialog.showMessageBox;
    }, response);

test("the Genos page may use the microphone and camera, and a screen the person chooses", async () => {
    await answerScreenQuestion(0);
    await genos.bringToFront();
    expect(await askForMedia(genos)).toEqual({
        microphone: "allowed",
        camera: "allowed",
        screen: "allowed",
    });
    const media = process.platform === "darwin" ? [] : [MEDIA_QUESTION];
    expect((await recorded(app)).dialogs).toEqual([...media, "Share your screen in this huddle?"]);

    await answerScreenQuestion(1);
    expect((await askForMedia(genos)).screen).toBe("refused");
});

const MEDIA_QUESTION = "Let Genos use your microphone and camera?";

/** Whether the page is told it may use them, without asking for them. */
const toldAllowed = () =>
    genos.evaluate(async () => {
        const name = "microphone" as PermissionName;
        return (await navigator.permissions.query({ name })).state === "granted";
    });

test("a no to the microphone and camera is kept, and Settings changes it", async () => {
    test.skip(process.platform === "darwin", "a Mac asks by itself");
    expect(await toldAllowed()).toBe(false);
    // The stand-in for the dialog answers its second button: "Don't allow".
    const refused = { microphone: "refused", camera: "refused", screen: "refused" };
    expect(await askForMedia(genos)).toEqual(refused);
    expect(await askForMedia(genos)).toEqual(refused);
    const asked = (await recorded(app)).dialogs.filter((message) => message === MEDIA_QUESTION);
    expect(asked).toHaveLength(1);
    expect(await toldAllowed()).toBe(false);

    await call(app, "openSettings");
    const settings = await pageFor(app, "settings.html");
    const choice = settings.getByLabel("Microphone and camera");
    await expect(choice).toHaveValue("block");
    await choice.selectOption({ label: "Allow" });
    await expect(settings.getByRole("status")).toHaveText("✓ Saved");
    expect(await askForMedia(genos)).toMatchObject({ microphone: "allowed", camera: "allowed" });
    expect(await toldAllowed()).toBe(true);

    await choice.selectOption({ label: "Don't allow" });
    expect(await askForMedia(genos)).toMatchObject({ microphone: "refused", camera: "refused" });
    expect(await toldAllowed()).toBe(false);
});

test("a yes to the microphone and camera stays after a restart", async () => {
    test.skip(process.platform === "darwin", "a Mac asks by itself");
    await app.close();
    const dataDir = newDataDir();
    const fake = ["--use-fake-device-for-media-stream"];
    app = await launch(site.origin, dataDir, {}, fake);
    genos = await pageFor(app, "/workspace");
    await answerScreenQuestion(0);
    expect(await askForMedia(genos)).toMatchObject({ microphone: "allowed", camera: "allowed" });
    await app.close();

    app = await launch(site.origin, dataDir, {}, fake);
    genos = await pageFor(app, "/workspace");
    expect(await askForMedia(genos)).toMatchObject({ microphone: "allowed", camera: "allowed" });
    expect((await recorded(app)).dialogs).not.toContain(MEDIA_QUESTION);
});

// Electron also takes the older form of getUserMedia for a screen.
test("the older way to ask for the screen asks the person too", async () => {
    const takeScreen = () =>
        genos.evaluate(async () => {
            try {
                const constraints = { video: { mandatory: { chromeMediaSource: "desktop" } } };
                const stream = await navigator.mediaDevices.getUserMedia(
                    constraints as unknown as MediaStreamConstraints
                );
                stream.getTracks().forEach((track) => track.stop());
                return "allowed";
            } catch {
                return "refused";
            }
        });
    const withSound = await genos.evaluate(() =>
        navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }).then(
            () => "allowed",
            () => "refused"
        )
    );
    expect(withSound).toBe("refused");
    await answerScreenQuestion(1);
    expect(await takeScreen()).toBe("refused");
    expect((await recorded(app)).dialogs).toEqual(["Share your screen in this huddle?"]);
});

test("no frame and no other site gets the microphone, camera or screen", async () => {
    await answerScreenQuestion(0);
    for (const frame of genos.frames().filter((found) => found.url().endsWith("/embed"))) {
        expect(await askForMedia(frame), frame.url()).toEqual(nothing);
    }
    // Another site in the window itself.
    await app.evaluate(
        ({ BrowserWindow }, url) =>
            BrowserWindow.getAllWindows()
                .find((window) => window.webContents.getURL().includes("/workspace"))!
                .loadURL(url),
        `${site.otherSite}/landing`
    );
    await genos.waitForURL(`${site.otherSite}/landing`);
    expect(await askForMedia(genos)).toEqual(nothing);
    // Nor do the app's own windows.
    expect(await askForMedia(await pageFor(app, "capture.html"))).toEqual(nothing);
    expect((await recorded(app)).dialogs).toEqual([]);
});

test("permissions that are not listed are refused", async () => {
    const result = await genos.evaluate(async () => {
        const name = async (run: () => Promise<unknown>) => {
            try {
                await run();
                return "allowed";
            } catch (error) {
                return (error as Error).name;
            }
        };
        return {
            location: await new Promise<number>((resolve) =>
                navigator.geolocation.getCurrentPosition(
                    () => resolve(0),
                    (error) => resolve(error.code),
                    { timeout: 5000 }
                )
            ),
            clipboardRead: await name(() => navigator.clipboard.readText()),
            notifications: Notification.permission,
            copy: await name(() => navigator.clipboard.writeText("copied")),
        };
    });
    expect(result).toMatchObject({
        location: 1,
        clipboardRead: "NotAllowedError",
        notifications: "granted",
        copy: "allowed",
    });

    // The same request from an embedded page of another site.
    const embedded = genos.frames().find((frame) => frame.url() === `${site.otherSite}/embed`)!;
    expect(await embedded.evaluate(() => Notification.permission)).not.toBe("granted");
});

test("an open Settings window shows the answer given to the question", async () => {
    test.skip(process.platform === "darwin", "a Mac asks by itself");
    await call(app, "openSettings");
    const settings = await pageFor(app, "settings.html");
    const choice = settings.getByLabel("Microphone and camera");
    await expect(choice).toHaveValue("ask");
    await askForMedia(genos);
    await expect(choice).toHaveValue("block");
});
