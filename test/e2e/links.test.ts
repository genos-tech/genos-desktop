/** A link into Genos from outside the app shows its page in the app's window, and nothing else. */
import { expect, test } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { launch, pageFor } from "./launch.js";

test("a Genos link opens its page; another link changes nothing", async () => {
    const site = await startFakeSite();
    const app = await launch(site.origin);
    const page = await pageFor(app, "/workspace");
    const open = (url: string) =>
        app.evaluate(
            ({ app: electron }, address) =>
                void electron.emit("open-url", { preventDefault() {} }, address),
            url
        );

    await open("dev.genosai.desktop:/open?path=%2Fworkspace%2Ftasks%3Fx%3D1");
    await page.waitForURL(`${site.origin}/workspace/tasks?x=1`);

    await open("dev.genosai.desktop:/open?path=%2F%2Fexample.com%2Fworkspace");
    await open("dev.genosai.desktop:/open?path=%2Fsignin");
    await open("https://example.com/workspace/notes");
    await page.waitForTimeout(500);
    expect(page.url()).toBe(`${site.origin}/workspace/tasks?x=1`);

    // A second start of the app with a link, as other systems deliver it.
    await app.evaluate(
        ({ app: electron }) =>
            void electron.emit("second-instance", {}, [
                "genos",
                "dev.genosai.desktop:/open?path=%2Fworkspace%2Fnotes",
            ])
    );
    await page.waitForURL(`${site.origin}/workspace/notes`);

    await app.close();
    site.close();
});

test("a page that can open a link itself is not loaded again; any other is", async () => {
    const site = await startFakeSite();
    const app = await launch(site.origin);
    const page = await pageFor(app, "/workspace");
    const open = (path: string) =>
        app.evaluate(
            ({ app: electron }, address) =>
                void electron.emit("open-url", { preventDefault() {} }, address),
            `dev.genosai.desktop:/open?path=${encodeURIComponent(path)}`
        );
    // Gone after a new load, as unsent text would be.
    const keep = () =>
        page.evaluate(() => void Object.assign(window, { unsent: "half a sentence" }));
    const kept = () => page.evaluate(() => (window as { unsent?: string }).unsent ?? null);
    const opened = () => page.evaluate(() => (window as unknown as { opened: string[] }).opened);

    await page.goto(`${site.origin}/workspace?opens`);
    await keep();
    await open("/workspace/notes/my/12?block=abc&opens");
    await page.waitForURL(`${site.origin}/workspace/notes/my/12?block=abc&opens`);
    expect(await kept()).toBe("half a sentence");
    expect(await opened()).toEqual(["/workspace/notes/my/12?block=abc&opens"]);

    // Only what the app accepts from a link reaches the page.
    await open("/signin");
    await page.waitForTimeout(500);
    expect(await opened()).toHaveLength(1);

    // The page says it cannot: the address is loaded.
    await open("/workspace/fresh?opens");
    await page.waitForURL(`${site.origin}/workspace/fresh?opens`);
    await expect.poll(kept).toBeNull();

    // Signed out, the page takes its handler away.
    await keep();
    await page.evaluate(() => (window as unknown as { stopOpening(): void }).stopOpening());
    await open("/workspace/tasks");
    await page.waitForURL(`${site.origin}/workspace/tasks`);
    await expect.poll(kept).toBeNull();

    // The new page has no handler, as an older one: its address is loaded too.
    await keep();
    await open("/workspace/notes");
    await page.waitForURL(`${site.origin}/workspace/notes`);
    await expect.poll(kept).toBeNull();

    await app.close();
    site.close();
});
