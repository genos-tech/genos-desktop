import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
    linkIn,
    loginItem,
    squirrelEvent,
    squirrelShortcutArgs,
    squirrelUpdater,
} from "../../src/main/platform.js";

describe("a link the app was started with", () => {
    it("is found among the other arguments", () => {
        const argv = ["Genos.exe", "--allow-file-access", "dev.genosai.desktop:/oauth?state=a"];
        expect(linkIn(argv, "dev.genosai.desktop")).toBe(argv[2]);
    });

    it("is nothing else", () => {
        expect(linkIn(["Genos.exe", "https://genosai.dev"], "dev.genosai.desktop")).toBeUndefined();
        expect(linkIn(["dev.genosai.desktopx:/open"], "dev.genosai.desktop")).toBeUndefined();
    });
});

describe("the Windows installer's calls", () => {
    it("are only its own first argument", () => {
        expect(squirrelEvent(["Genos.exe", "--squirrel-install", "0.1.0"])).toBe("install");
        expect(squirrelEvent(["Genos.exe", "--squirrel-uninstall"])).toBe("uninstall");
        expect(squirrelEvent(["Genos.exe", "--squirrel-firstrun"])).toBeNull();
        expect(squirrelEvent(["Genos.exe", "link", "--squirrel-install"])).toBeNull();
        expect(squirrelEvent(["Genos.exe"])).toBeNull();
    });

    it("make and remove the shortcuts", () => {
        expect(squirrelShortcutArgs("install", "Genos.exe")).toEqual([
            "--createShortcut=Genos.exe",
        ]);
        expect(squirrelShortcutArgs("updated", "Genos.exe")).toEqual([
            "--createShortcut=Genos.exe",
        ]);
        expect(squirrelShortcutArgs("uninstall", "Genos.exe")).toEqual([
            "--removeShortcut=Genos.exe",
        ]);
        expect(squirrelShortcutArgs("obsolete", "Genos.exe")).toBeNull();
    });
});

describe("starting at login on Windows", () => {
    const execPath = join("root", "Genos", "app-0.1.0", "Genos.exe");

    it("names the program that stays through updates, for an installed app", () => {
        expect(loginItem(execPath, true)).toEqual({
            path: join("root", "Genos", "Genos.exe"),
            args: ["--hidden"],
        });
        expect(squirrelUpdater(execPath)).toBe(join("root", "Genos", "Update.exe"));
    });

    it("names the program itself otherwise", () => {
        expect(loginItem(execPath, false).path).toBe(execPath);
    });
});
