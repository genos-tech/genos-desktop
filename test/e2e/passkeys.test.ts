/**
 * What the page learns about passkeys. The sheet itself is macOS's and needs a signed build and a
 * person's finger: it is tried by hand.
 */
import { join } from "node:path";
import { expect, test, type ElectronApplication } from "@playwright/test";

import { PASSKEYS_SWITCH } from "../../src/shared/passkeys.js";
import { startFakeSite } from "./fakeSite.js";
import { launch, pageFor } from "./launch.js";

type Bridge = { genosDesktop?: { passkeys?: unknown } };

let site: Awaited<ReturnType<typeof startFakeSite>>;
let app: ElectronApplication;

test.beforeEach(async () => {
    site = await startFakeSite();
});

test.afterEach(async () => {
    await app.close();
    site.close();
});

test("a build that is not signed for them says there are none", async () => {
    app = await launch(site.origin);
    const genos = await pageFor(app, "/workspace");
    expect(await genos.evaluate(() => (window as Bridge).genosDesktop?.passkeys)).toBe(false);
});

test("the page of the site alone is told when there are", async () => {
    app = await launch(site.origin);
    await pageFor(app, "/workspace");
    const told = await app.evaluate(
        async ({ BrowserWindow }, { origin, preload, passkeys }) => {
            const window = new BrowserWindow({
                show: false,
                webPreferences: {
                    preload,
                    sandbox: true,
                    contextIsolation: true,
                    additionalArguments: [`--genos-origin=${origin}`, passkeys],
                },
            });
            const ask = () =>
                window.webContents.executeJavaScript("String(window.genosDesktop?.passkeys)");
            await window.loadURL(`${origin}/workspace`);
            const here = await ask();
            // The same server under another name is another site.
            await window.loadURL(`${origin.replace("127.0.0.1", "localhost")}/workspace`);
            const elsewhere = await ask();
            window.destroy();
            return { here, elsewhere };
        },
        {
            origin: site.origin,
            preload: join(process.cwd(), "dist/preload/site.cjs"),
            passkeys: PASSKEYS_SWITCH,
        }
    );
    expect(told).toEqual({ here: "true", elsewhere: "undefined" });
});
