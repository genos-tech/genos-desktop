import { describe, expect, it } from "vitest";

import { parseGenosLink } from "../../src/main/security.js";

const origin = "https://genosai.dev";
const app = (path: string) => `dev.genosai.desktop:/open?path=${encodeURIComponent(path)}`;
const task = "/workspace/tasks/project/1/task/5803";

describe("a link into Genos", () => {
    it.each([
        ["the app's own form", app(task), task],
        ["the site's address", `${origin}${task}`, task],
        ["the workspace itself", app("/workspace"), "/workspace"],
        ["a query", app("/workspace/notes/my/12?block=abc"), "/workspace/notes/my/12?block=abc"],
        [
            "what the site opens to link a browser",
            app("/workspace?linkBrowser=a_b-1"),
            "/workspace?linkBrowser=a_b-1",
        ],
        ["no hash", `${origin}${task}#top`, task],
    ])("opens %s", (_what, url, path) => {
        expect(parseGenosLink(url, origin)).toBe(path);
    });

    it.each([
        ["another host", `https://example.com${task}`],
        ["a look-alike host", `https://genosai.dev.example.com${task}`],
        ["plain http", `http://genosai.dev${task}`],
        ["a name and password", `https://a:b@genosai.dev${task}`],
        ["a page outside the workspace", `${origin}/oauth/success#next=/x`],
        ["a sign-in page", app("/signin")],
        ["a way out with dots", app("/workspace/../signin")],
        ["a way out with encoded dots", app("/workspace/%2e%2e/signin")],
        ["an encoded slash", app("/workspace/%2Fexample.com")],
        ["a backslash", app("/workspace\\..\\signin")],
        ["an address in the path", app("//example.com/workspace")],
        ["a whole address", app(`${origin}${task}`)],
        ["a look-alike start", app("/workspaces")],
        ["a second value", `${app(task)}&code=1`],
        ["no path", "dev.genosai.desktop:/open?"],
        ["a hash on the app's form", `${app(task)}#x`],
        ["a sign-in's return", "dev.genosai.desktop:/oauth?code=x&state=y"],
        ["a script", "javascript:alert(1)"],
        ["a file", "file:///etc/passwd"],
        ["something very long", app(`/workspace/${"a".repeat(3000)}`)],
        ["nothing", ""],
    ])("refuses %s", (_what, url) => {
        expect(parseGenosLink(url, origin)).toBeNull();
    });
});
