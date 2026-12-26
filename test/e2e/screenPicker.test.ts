/** Two screens on Windows and Linux: the person clicks a picture of the one to share. */
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { launch, pageFor, recorded } from "./launch.js";

test.skip(process.platform === "darwin", "A Mac asks with buttons or has its own picker");

let site: Awaited<ReturnType<typeof startFakeSite>>;
let app: ElectronApplication;
let genos: Page;

test.beforeEach(async () => {
    site = await startFakeSite();
    app = await launch(site.origin);
    genos = await pageFor(app, "/workspace");
    // A second screen, made of the one the computer has.
    await app.evaluate(({ desktopCapturer }) => {
        const getSources = desktopCapturer.getSources.bind(desktopCapturer);
        desktopCapturer.getSources = async (options) => {
            const [screen] = await getSources(options);
            return [screen!, screen!];
        };
    });
});

test.afterEach(async () => {
    await app.close();
    site.close();
});

const takeScreen = () =>
    genos.evaluate(() =>
        navigator.mediaDevices.getDisplayMedia().then(
            (stream) => {
                stream.getTracks().forEach((track) => track.stop());
                return "allowed";
            },
            () => "refused"
        )
    );

const picker = async () => {
    const page = await pageFor(app, "screens.html");
    await expect(page.getByRole("button", { name: "Screen 2" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
    return page;
};

const gone = () =>
    expect
        .poll(() => app.windows().filter((page) => page.url().includes("screens.html")).length)
        .toBe(0);

test("a click on a picture shares that screen", async () => {
    const taken = takeScreen();
    const page = await picker();
    await expect(page.getByRole("heading")).toHaveText("Share your screen in this huddle?");
    await expect
        .poll(() =>
            page
                .locator("img")
                .evaluateAll((images) =>
                    images.map((image) => (image as HTMLImageElement).naturalWidth > 0)
                )
        )
        .toEqual([true, true]);
    await page.getByRole("button", { name: "Screen 2" }).click();
    expect(await taken).toBe("allowed");
    await gone();
    expect((await recorded(app)).dialogs).toEqual([]);
});

for (const key of ["Enter", "Escape"]) {
    test(`${key} shares nothing`, async () => {
        const taken = takeScreen();
        const page = await picker();
        // The window closes under the key press.
        await page.keyboard.press(key).catch(() => {});
        expect(await taken).toBe("refused");
        await gone();
    });
}

test("Enter on a picture shares nothing, Space shares it", async () => {
    const taken = takeScreen();
    const page = await picker();
    const first = page.getByRole("button", { name: "Screen 1" });
    await first.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    await expect(first).toBeVisible();
    await page.keyboard.press("Space").catch(() => {});
    expect(await taken).toBe("allowed");
});

test("a page that reloads takes its question with it", async () => {
    void takeScreen().catch(() => {});
    await picker();
    await genos.reload();
    await gone();
});

test("closing the window of pictures, or the Genos window, shares nothing", async () => {
    for (const closing of ["screens.html", "/workspace"]) {
        const taken = takeScreen();
        await picker();
        await app.evaluate(
            ({ BrowserWindow }, part) =>
                BrowserWindow.getAllWindows()
                    .find((window) => window.webContents.getURL().includes(part))!
                    .close(),
            closing
        );
        expect(await taken, closing).toBe("refused");
        await gone();
    }
});
