/**
 * A second start reads the site's code from the computer. Code files of the site carry a hash in
 * their name and are marked never to change, so the app has to keep its cache between starts.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";

import { launch, newDataDir, pageFor } from "./launch.js";

const CODE = "/assets/index-0a1b2c3d.js";

/** The page is asked about on every start and the code file never again, as on genosai.dev. */
const startSite = async () => {
    const asked: string[] = [];
    const server: Server = createServer((request, response) => {
        asked.push(request.url ?? "");
        if (request.url === CODE) {
            response.setHeader("content-type", "text/javascript");
            response.setHeader("cache-control", "public, max-age=31536000, immutable");
            return void response.end("document.body.dataset.ran = 'yes';");
        }
        response.setHeader("content-type", "text/html");
        response.setHeader("cache-control", "no-cache");
        response.end(
            `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fake Genos</title></head>
<body><h1>Workspace</h1><script type="module" src="${CODE}"></script></body></html>`
        );
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return {
        origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        times: (path: string) => asked.filter((url) => url === path).length,
        close: () => {
            server.closeAllConnections();
            server.close();
        },
    };
};

test("a second start does not download the site's code again", async () => {
    const site = await startSite();
    const dataDir = newDataDir();
    try {
        for (const start of [1, 2]) {
            const app = await launch(site.origin, dataDir);
            const genos = await pageFor(app, "/workspace");
            await expect(genos.locator("body")).toHaveAttribute("data-ran", "yes");
            await app.close();
            expect(site.times("/workspace"), `pages asked for after start ${start}`).toBe(start);
        }
        expect(site.times(CODE)).toBe(1);
    } finally {
        site.close();
    }
});
