import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

import { startFakeSite } from "./fakeSite.js";
import { launch, newDataDir, pageFor } from "./launch.js";

test("a sign-out leaves no unsaved text behind; a renewal of the session does", async () => {
    const site = await startFakeSite();
    const data = newDataDir();
    const draft = () =>
        JSON.parse(readFileSync(join(data, "quick-capture-draft.json"), "utf8")) as {
            text: string;
        };
    const app = await launch(site.origin, data);
    try {
        const genos = await pageFor(app, "/workspace");
        const call = (path: string) => genos.evaluate((to) => fetch(to).then(() => null), path);
        const capture = await pageFor(app, "capture.html");
        await capture.locator("textarea").fill("Only for me");
        await expect.poll(() => draft().text).toBe("Only for me");

        await call("/session");
        await call("/session");
        await genos.waitForTimeout(500);
        expect(draft().text).toBe("Only for me");

        await call("/logout");
        await expect.poll(() => draft().text).toBe("");
    } finally {
        await app.close();
        site.close();
    }
});
