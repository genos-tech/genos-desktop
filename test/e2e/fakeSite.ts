/** A stand-in for genosai.dev with only what the safety tests need. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/** What the real page does with the window strip (genos-frontend, src/index.css). */
const STRIP = `<style>
  :root { color-scheme: light dark; font: 15px system-ui; }
  :root[data-window-strip] body { margin: 0; padding: 50px 12px 12px; }
  :root[data-window-strip] body::before {
    content: ""; position: fixed; inset: 0 0 auto; box-sizing: border-box; height: var(--window-strip-h, 38px);
    background: light-dark(#f6f4f9, #110f15); border-bottom: 1px solid light-dark(#e3dfe8, #26232d);
    -webkit-app-region: drag;
  }
</style><script>window.early = document.documentElement.hasAttribute("data-window-strip");</script>`;

const page = (title: string, body: string) =>
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${STRIP}</head><body>${body}</body></html>`;

const workspace = (otherSite: string) =>
    page(
        "Fake Genos",
        `<h1>Workspace</h1>
<a id="foreign" href="${otherSite}/landing">a foreign link</a>
<a id="foreign-tab" href="${otherSite}/tab" target="_blank">a foreign link in a new tab</a>
<a id="mail" href="mailto:someone@example.com">mail</a>
<a id="google" href="/api/v2/oauth/google/initiate/?intent=login">Google</a>
<iframe id="same" src="/embed" allow="microphone; camera; display-capture"></iframe>
<iframe id="other" src="${otherSite}/embed" allow="microphone; camera; display-capture"></iframe>
<script>
  window.questions = [];
  window.signInAnswers = { check: { ok: true }, finish: { ok: true, account: { name: "Ann", email: "ann@example.com" } } };
  if (window.genosDesktop && location.search.includes("signin")) {
    window.genosDesktop.onSignIn(async (question) => {
      // Kept in the address bar's storage too: the finish is followed by a new page.
      window.questions.push(question);
      sessionStorage.setItem("questions", JSON.stringify(window.questions));
      return window.signInAnswers[question.step];
    });
  }
  // A page that opens links itself, as the real one does with its router.
  window.opened = [];
  if (window.genosDesktop && location.search.includes("opens")) {
    window.stopOpening = window.genosDesktop.onOpen((path) => {
      window.opened.push(path);
      if (path.includes("fresh")) return false;
      history.pushState(null, "", path);
      return true;
    });
  }
  window.captures = [];
  window.answer = { ok: true };
  if (window.genosDesktop && !location.search.includes("nohandler")) {
    window.stop = window.genosDesktop.onCapture(async (request) => {
      window.captures.push(request);
      if (window.answer === "never") return new Promise(() => {});
      return window.answer;
    });
  }
</script>`
    );

/** One pixel. */
const PICTURE = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpEqwAAAABJRU5ErkJggg==",
    "base64"
);

const ERROR_PAGE = page(
    "Server error",
    `<h1>The server's own error page</h1>
<script>requestAnimationFrame(() => fetch("/drawn", { method: "POST", keepalive: true }));</script>`
);

/** Passes a page's answer on as it came, as the real site's service worker does. */
const WORKER = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
    if (event.request.mode === "navigate") event.respondWith(fetch(event.request));
});`;

const listen = (server: Server): Promise<string> =>
    new Promise((resolve) => {
        server.listen(0, "127.0.0.1", () => {
            resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
        });
    });

/** With `silent`, the site takes connections and never answers, as a very slow network does. */
export const startFakeSite = async ({ silent = false } = {}) => {
    let otherSite = "";
    const other = createServer((request, response) => {
        // A picture as the media host serves it, and one that does not let other sites read it.
        if (request.url?.startsWith("/avatar.png")) {
            response.setHeader("content-type", "image/png");
            if (!request.url.includes("closed")) {
                response.setHeader("access-control-allow-origin", "*");
            }
            const wait = request.url.includes("slow") ? 800 : 0;
            return void setTimeout(() => response.end(PICTURE), wait);
        }
        response.setHeader("content-type", "text/html");
        response.end(page("Another site", "<h1>Another site</h1>"));
    });
    otherSite = await listen(other);

    /** What the server answers about the lowest supported version per app. */
    const versions: { desktop?: { minimum: string } } = {};

    /** With a `status`, the server answers every page with its own error page. */
    const down: { status?: number } = {};
    /** What that error page reports if it ever gets drawn, and the addresses asked for. */
    const seen = { drawn: 0, asked: [] as string[] };

    const site = createServer((request, response) => {
        if (silent) return;
        if (request.url === "/drawn") {
            seen.drawn += 1;
            return void response.end();
        }
        seen.asked.push(request.url ?? "");
        if (request.url === "/sw.js") {
            response.setHeader("content-type", "text/javascript");
            return void response.end(WORKER);
        }
        if (down.status) {
            response.statusCode = down.status;
            response.setHeader("content-type", "text/html");
            return void response.end(ERROR_PAGE);
        }
        if (request.url === "/api/v2/app/versions/") {
            response.setHeader("content-type", "application/json");
            return void response.end(JSON.stringify(versions));
        }
        // The session cookie, given and taken back as genos-api does it.
        if (request.url?.startsWith("/session") || request.url === "/logout") {
            const out = request.url === "/logout";
            // `/session/anna` is a session of hers; `/session` one that names nobody.
            const who = request.url?.split("/")[2];
            const claims = Buffer.from(JSON.stringify({ user_id: who })).toString("base64url");
            const session = who ? `e30.${claims}.${seen.asked.length}` : String(seen.asked.length);
            const life = out ? "expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0" : "Max-Age=3600";
            response.setHeader(
                "set-cookie",
                `refresh=${out ? '""' : session}; ${life}; HttpOnly; Path=/; SameSite=Lax`
            );
            return void response.end();
        }
        if (request.url === "/avatar.png") {
            response.setHeader("content-type", "image/png");
            return void response.end(PICTURE);
        }
        response.setHeader("content-type", "text/html");
        response.end(
            request.url?.startsWith("/embed")
                ? page("Embedded", "<p>embedded</p>")
                : workspace(otherSite)
        );
    });
    const origin = await listen(site);

    return {
        origin,
        otherSite,
        versions,
        down,
        seen,
        close: () => {
            site.closeAllConnections();
            other.closeAllConnections();
            site.close();
            other.close();
        },
    };
};
