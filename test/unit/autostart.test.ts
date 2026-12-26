import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
    autostartEntry,
    autostartFile,
    createAutostart,
    isSwitchedOn,
} from "../../src/main/autostart.js";

// The file is written on Linux only: these paths are Linux paths.
const linux = describe.skipIf(process.platform === "win32");

linux("where the autostart file goes", () => {
    const usual = "/home/a/.config/autostart/dev.genosai.desktop.desktop";

    it("is the person's own autostart folder", () => {
        expect(autostartFile({}, "/home/a")).toBe(usual);
        expect(autostartFile({ XDG_CONFIG_HOME: "/c" }, "/home/a")).toBe(
            "/c/autostart/dev.genosai.desktop.desktop"
        );
    });

    it("ignores a folder that is not a full path, as the standard says", () => {
        expect(autostartFile({ XDG_CONFIG_HOME: "config" }, "/home/a")).toBe(usual);
        expect(autostartFile({ XDG_CONFIG_HOME: "" }, "/home/a")).toBe(usual);
    });
});

describe("the autostart file", () => {
    it("starts the program unseen, and is skipped once the program is gone", () => {
        const entry = autostartEntry("/usr/lib/dev.genosai.desktop/Genos", ["--hidden"]);
        expect(entry).toContain("\nTryExec=/usr/lib/dev.genosai.desktop/Genos\n");
        expect(entry).toContain('\nExec="/usr/lib/dev.genosai.desktop/Genos" "--hidden"\n');
        expect(entry.startsWith("[Desktop Entry]\nType=Application\nName=Genos\n")).toBe(true);
    });

    it("keeps a path with spaces and signs one argument", () => {
        const entry = autostartEntry("/opt/My Apps/100% $HOME/Genos", []);
        expect(entry).toContain('\nExec="/opt/My Apps/100%% \\\\$HOME/Genos"\n');
        expect(entry).toContain("\nTryExec=/opt/My Apps/100% $HOME/Genos\n");
    });

    it("counts as off when a settings tool switched it off", () => {
        expect(isSwitchedOn("[Desktop Entry]\nName=Genos\n")).toBe(true);
        expect(isSwitchedOn("[Desktop Entry]\nHidden=true\n")).toBe(false);
        expect(isSwitchedOn("[Desktop Entry]\nX-GNOME-Autostart-enabled = false\n")).toBe(false);
    });
});

describe("starting at login on Linux", () => {
    const file = () => join(mkdtempSync(join(tmpdir(), "autostart-")), "autostart", "g.desktop");

    it("is the file being there, made and removed", () => {
        const path = file();
        const autostart = createAutostart(path, "/usr/bin/genos", ["--hidden"]);
        expect(autostart.enabled()).toBe(false);
        autostart.set(true);
        expect(autostart.enabled()).toBe(true);
        expect(readFileSync(path, "utf8")).toBe(autostartEntry("/usr/bin/genos", ["--hidden"]));
        autostart.set(false);
        autostart.set(false);
        expect(autostart.enabled()).toBe(false);
    });

    it("is written anew when a settings tool had switched it off", () => {
        const path = file();
        const autostart = createAutostart(path, "/usr/bin/genos", []);
        autostart.set(true);
        writeFileSync(path, "[Desktop Entry]\nHidden=true\n");
        expect(autostart.enabled()).toBe(false);
        autostart.set(true);
        expect(autostart.enabled()).toBe(true);
    });

    it("stays off, without failing, where the file cannot be written", () => {
        const blocked = file();
        createAutostart(blocked, "/usr/bin/genos", []).set(true);
        // A file where the folder would have to be.
        const autostart = createAutostart(join(blocked, "g.desktop"), "/usr/bin/genos", []);
        autostart.set(true);
        expect(autostart.enabled()).toBe(false);
    });
});
