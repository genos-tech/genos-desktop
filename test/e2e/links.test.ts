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
