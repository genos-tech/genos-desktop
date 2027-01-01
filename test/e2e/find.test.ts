/** Find on the page: the real keys' menu items, the real bar, Chromium's own search. */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { isShown, launch, newDataDir, pageFor } from "./launch.js";

const isMac = process.platform === "darwin";
const PRETEND = isMac ? [] : ["-r", "./test/e2e/pretendMac.cjs"];
const shots = process.env.GENOS_E2E_SHOTS;

let site: Awaited<ReturnType<typeof startFakeSite>>;
let app: ElectronApplication;
let genos: Page;

const start = async (switches: string[] = []) => {
    app = await launch(site.origin, newDataDir(), {}, switches);
    genos = await pageFor(app, "/workspace");
    await expect.poll(() => menu("find")).toBe(true);
    // The page can have loaded before its window is on the screen, and Find does nothing in a
    // window that is not: a click made too early is lost.
    await expect.poll(() => isShown(app, "/workspace"), { timeout: 20_000 }).toBe(true);
    // Twelve of the word, and one in another case.
    await genos.evaluate(() => {
        const list = document.createElement("ul");
        for (let n = 1; n <= 11; n++) {
            list.insertAdjacentHTML("beforeend", `<li>Invoice ${n} is a mango</li>`);
        }
        list.insertAdjacentHTML("beforeend", "<li>A MANGO in capitals</li>");
        document.body.append(list);
    });
};

/** Clicks an item of the application menu, as its keys do. True if the item is there. */
const menu = (id: string) =>
    app.evaluate(({ Menu }, name) => {
        const item = Menu.getApplicationMenu()?.getMenuItemById(name);
        item?.click();
        return !!item;
    }, id);

const openBar = async () => {
    await menu("find");
    const bar = await pageFor(app, "find.html");
    await expect.poll(() => barShown()).toBe(true);
    await expect(bar.locator("#text")).toBeFocused();
    return bar;
};

type View = Electron.WebContentsView;
const barShown = () =>
    app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some((window) =>
            (window.contentView.children as View[]).some(
                (view) => view.webContents?.getURL().includes("find.html") && view.getVisible()
            )
        )
    );
const barBounds = () =>
    app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().find((one) =>
            one.webContents.getURL().includes("/workspace")
        )!;
        const view = (window.contentView.children as View[]).find((one) =>
            one.webContents?.getURL().includes("find.html")
        )!;
        return { ...view.getBounds(), width_: window.getContentSize()[0]! };
    });
const focusIsIn = () =>
    app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL() ?? "");

test.beforeEach(async () => {
    site = await startFakeSite();
});

test.afterEach(async () => {
    // None yet in a test skipped before it starts one, which is the first after a failure.
    await app?.close();
    site.close();
});

test("typing counts the matches, and Enter, Shift+Enter and Find Next move between them", async () => {
    await start();
    const bar = await openBar();
    const count = bar.locator("#count");
    await bar.locator("#text").pressSequentially("mango");
    await expect(count).toHaveText("1 of 12");
    // The keys stay in the bar while the page is searched.
    await expect.poll(focusIsIn).toContain("find.html");
    await bar.press("#text", "Enter");
    await expect(count).toHaveText("2 of 12");
    await bar.press("#text", "Shift+Enter");
    await expect(count).toHaveText("1 of 12");
    await bar.press("#text", "Shift+Enter");
    await expect(count).toHaveText("12 of 12");
    await menu("find-next");
    await expect(count).toHaveText("1 of 12");
    await menu("find-previous");
    await expect(count).toHaveText("12 of 12");
    await bar.click("#next");
    await expect(count).toHaveText("1 of 12");
    await bar.click("#previous");
    await expect(count).toHaveText("12 of 12");
    // Find again keeps the place.
    await menu("find");
    await bar.press("#text", "Shift+Enter");
    await expect(count).toHaveText("11 of 12");
});

test("the bar's own text is not a match", async () => {
    await start();
    const bar = await openBar();
    await bar.fill("#text", "zebra-stripes");
    await expect(bar.locator("#count")).toHaveText("No results");
    await bar.fill("#text", "Find on this page");
    await expect(bar.locator("#count")).toHaveText("No results");
    await bar.fill("#text", "");
    await expect(bar.locator("#count")).toHaveText("");
});

test("Escape closes, the keys go back to the page, and the word is there next time", async () => {
    await start();
    let bar = await openBar();
    await bar.fill("#text", "mango");
    await expect(bar.locator("#count")).toHaveText("1 of 12");
    await bar.press("#text", "Escape");
    await expect.poll(barShown).toBe(false);
    await expect.poll(focusIsIn).toContain("/workspace");

    bar = await openBar();
    await expect(bar.locator("#text")).toHaveValue("mango");
    await expect(bar.locator("#count")).toHaveText("1 of 12");
    await bar.click("#close");
    await expect.poll(barShown).toBe(false);

    // Find Next with the bar closed opens it again.
    await menu("find-next");
    await expect.poll(barShown).toBe(true);
    // Escape pressed in the page closes it too. Sent as the system sends a key: Playwright's own
    // key presses pass by the app.
    await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
            .find((window) => window.webContents.getURL().includes("/workspace"))!
            .webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" })
    );
    await expect.poll(barShown).toBe(false);
});

test("a sign-out forgets what was looked for", async () => {
    await start();
    let bar = await openBar();
    await bar.fill("#text", "mango");
    await expect(bar.locator("#count")).toHaveText("1 of 12");
    await genos.evaluate(() => fetch("/session"));
    await genos.evaluate(() => fetch("/logout"));
    await expect.poll(barShown).toBe(false);
    bar = await openBar();
    await expect(bar.locator("#text")).toHaveValue("");
});

test("a new page closes the bar", async () => {
    await start();
    const bar = await openBar();
    await bar.fill("#text", "mango");
    await genos.reload();
    await expect.poll(barShown).toBe(false);
});

test("the bar stays at the top right, below the Mac's strip, also in a narrow window", async () => {
    await start(PRETEND);
    await openBar();
    const wide = await barBounds();
    expect(wide.y).toBe(38 + 8);
    expect(wide.x + wide.width).toBe(wide.width_ - 8);
    await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
            .find((window) => window.webContents.getURL().includes("/workspace"))!
            .setContentSize(420, 600)
    );
    await expect.poll(async () => (await barBounds()).width_).toBe(420);
    await expect
        .poll(async () => {
            const bounds = await barBounds();
            return bounds.x >= 0 && bounds.x + bounds.width === 412;
        })
        .toBe(true);
});

test("the bar wears the theme of the page under it", async () => {
    await start(PRETEND);
    await app.evaluate(({ nativeTheme }) => void (nativeTheme.themeSource = "light"));
    const theme = (mode: "light" | "dark") =>
        genos.evaluate((next) => {
            const html = document.documentElement;
            html.setAttribute("data-joy-color-scheme", next);
            html.style.colorScheme = next;
        }, mode);
    await theme("dark");
    const bar = await openBar();
    await expect(bar.locator("html")).toHaveAttribute("data-theme", "dark");
    for (const mode of ["dark", "light"] as const) {
        await theme(mode);
        await expect(bar.locator("html")).toHaveAttribute("data-theme", mode);
        await bar.fill("#text", "");
        await bar.fill("#text", "mango");
        await expect(bar.locator("#count")).toContainText("of 12");
        await picture(`find-${mode}`);
    }
});

test("the real keys open the bar, move and close it", async () => {
    test.skip(!process.env.GENOS_E2E_XDOTOOL, "needs xdotool and an X display");
    await start();
    const key = (...keys: string[]) => execFileSync("xdotool", ["key", "--delay", "100", ...keys]);
    await genos.bringToFront();
    await genos.locator("h1").click();
    key("ctrl+f");
    await expect.poll(barShown).toBe(true);
    const bar = await pageFor(app, "find.html");
    await expect.poll(focusIsIn).toContain("find.html");
    execFileSync("xdotool", ["type", "--delay", "80", "mango"]);
    await expect(bar.locator("#count")).toHaveText("1 of 12");
    key("Return");
    await expect(bar.locator("#count")).toHaveText("2 of 12");
    key("ctrl+g");
    await expect(bar.locator("#count")).toHaveText("3 of 12");
    key("ctrl+shift+g");
    await expect(bar.locator("#count")).toHaveText("2 of 12");
    key("Escape");
    await expect.poll(barShown).toBe(false);
    await expect.poll(focusIsIn).toContain("/workspace");

    // Escape with the keys in the page closes it too.
    key("ctrl+f");
    await expect.poll(barShown).toBe(true);
    await genos.locator("h1").click();
    await genos.bringToFront();
    key("Escape");
    await expect.poll(barShown).toBe(false);
});

/** The whole screen: a picture of the window alone would not have the bar's view in it. */
async function picture(name: string) {
    if (!shots || (!isMac && !process.env.GENOS_E2E_XDOTOOL)) return;
    mkdirSync(shots, { recursive: true });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const file = join(shots, `${name}.png`);
    if (isMac) execFileSync("screencapture", ["-x", file]);
    else execFileSync("import", ["-window", "root", file]);
}
