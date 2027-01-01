import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FuseV1Options } from "@electron/fuses";
import { describe, expect, it } from "vitest";

import { FUSES } from "../../fuses.config.js";
import { appMenu, trayMenu, type MenuActions } from "../../src/main/menus.js";
import { windowPreferences } from "../../src/main/preferences.js";
import { FORBIDDEN_SWITCHES } from "../../src/main/security.js";
import {
    WINDOW_STRIP_HEIGHT,
    WINDOW_STRIP_HEIGHT_NAME,
    WINDOW_STRIP_MARK,
} from "../../src/shared/windowStrip.js";

const sources = (directory: string): [string, string][] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return sources(path);
        return /\.(ts|html)$/.test(path)
            ? [[path, readFileSync(path, "utf8")] as [string, string]]
            : [];
    });

describe("every window", () => {
    const options = { preload: "/p.cjs", partition: "persist:genos", isPackaged: true };

    it("is isolated and sandboxed, without Node", () => {
        expect(windowPreferences(options)).toMatchObject({
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
            nodeIntegrationInSubFrames: false,
            nodeIntegrationInWorker: false,
            webSecurity: true,
            webviewTag: false,
            allowRunningInsecureContent: false,
        });
    });

    it("has no developer tools when packaged", () => {
        expect(windowPreferences(options).devTools).toBe(false);
        expect(windowPreferences({ ...options, isPackaged: false }).devTools).toBe(true);
    });

    it("is made with those settings", () => {
        const main = sources("src/main")
            .map(([, text]) => text)
            .join("\n");
        const windows = main.match(/new (BrowserWindow|WebContentsView)\(/g) ?? [];
        const preferences = main.match(/webPreferences: windowPreferences\(/g) ?? [];
        expect(windows.length).toBeGreaterThan(0);
        expect(preferences.length).toBe(windows.length);
        expect(main.match(/webPreferences:/g)?.length).toBe(windows.length);
    });
});

describe("the source", () => {
    it.each([
        ["runs no text as code", /\beval\(|new Function\(|executeJavaScript|insertCSS/],
        ["uses no remote module", /@electron\/remote|enableRemoteModule/],
        [
            "never turns certificate checks off",
            /["'`]certificate-error["'`]|setCertificateVerifyProc/,
        ],
        ["loads no file:// page", /loadFile\(|file:\/\//],
    ])("%s", (_name, forbidden) => {
        for (const [path, text] of sources("src")) {
            expect(forbidden.test(text), path).toBe(false);
        }
    });
});

describe("the window strip on a Mac", () => {
    it("is drawn by the app's own pages at the height the buttons are placed for", () => {
        const css = readFileSync("src/renderer/pages.css", "utf8");
        const strip = css.slice(css.indexOf(`:root[${WINDOW_STRIP_MARK}] body::before {`));
        expect(strip.slice(0, strip.indexOf("}"))).toContain(
            `height: var(${WINDOW_STRIP_HEIGHT_NAME}, ${WINDOW_STRIP_HEIGHT}px);`
        );
    });
});

describe("switches a packaged app refuses", () => {
    it.each(["remote-debugging-port", "ignore-certificate-errors", "no-sandbox"])("%s", (name) => {
        expect(FORBIDDEN_SWITCHES).toContain(name);
    });
});

describe("fuses of the packaged app", () => {
    it.each([
        ["RunAsNode", false],
        ["EnableCookieEncryption", true],
        ["EnableNodeOptionsEnvironmentVariable", false],
        ["EnableNodeCliInspectArguments", false],
        ["EnableEmbeddedAsarIntegrityValidation", true],
        ["OnlyLoadAppFromAsar", true],
        ["GrantFileProtocolExtraPrivileges", false],
    ] as const)("%s is %s", (name, value) => {
        expect(FUSES[FuseV1Options[name]]).toBe(value);
    });

    it("fails the build when Electron adds a fuse nobody decided on", () => {
        expect(FUSES.strictlyRequireAllFuses).toBe(true);
    });
});

describe("menus", () => {
    const actions: MenuActions = {
        openGenos: () => {},
        quickCapture: () => {},
        settings: () => {},
        back: () => {},
        forward: () => {},
        find: () => {},
        findNext: () => {},
        quit: () => {},
        checkForUpdates: () => {},
        restartToUpdate: () => {},
    };
    const labels = (items: { label?: string; type?: string }[]) =>
        items.filter((item) => item.type !== "separator").map((item) => item.label);

    it("under the icon: open, quick capture, shortcut, quit", () => {
        const items = trayMenu({ current: "CommandOrControl+Alt+G", registered: true }, actions);
        expect(labels(items)).toEqual(["Open Genos", "Quick capture", "Settings…", "Quit Genos"]);
        expect(items[1]!.accelerator).toBe("CommandOrControl+Alt+G");
    });

    it("says when the keys are taken", () => {
        const items = trayMenu({ current: "CommandOrControl+Alt+G", registered: false }, actions);
        expect(items[1]!.accelerator).toBeUndefined();
        expect(items[2]!.label).toBe("Settings… (keys in use)");
    });

    it("names no update without automatic updates", () => {
        const all = JSON.stringify([
            appMenu({ isMac: true, isPackaged: true, update: null }, actions),
            trayMenu({ current: "CommandOrControl+Alt+G", registered: true }, actions),
        ]);
        expect(all).not.toContain("Update");
    });

    it("offers a look for updates, and a restart once one is ready", () => {
        const items = (ready: boolean) =>
            appMenu({ isMac: true, isPackaged: true, update: { ready } }, actions)[0]!.submenu as {
                label?: string;
                type?: string;
            }[];
        expect(labels(items(false))).toContain("Check for Updates…");
        expect(labels(items(false))).not.toContain("Restart to update Genos");
        expect(labels(items(true))).toContain("Restart to update Genos");
        const tray = trayMenu({ current: "CommandOrControl+Alt+G", registered: true }, actions, {
            ready: true,
        });
        expect(labels(tray)).toEqual([
            "Open Genos",
            "Quick capture",
            "Settings…",
            "Restart to update Genos",
            "Quit Genos",
        ]);
    });

    it("offers no developer tools when packaged", () => {
        const menu = (isPackaged: boolean) =>
            JSON.stringify(appMenu({ isMac: true, isPackaged }, actions));
        expect(menu(true)).not.toContain("toggleDevTools");
        expect(menu(false)).toContain("toggleDevTools");
    });
});
