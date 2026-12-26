/**
 * Starting Genos at login on Linux. There is no list to ask the system for: a desktop starts what
 * has a file in the person's own autostart folder (freedesktop.org, Desktop Application Autostart).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

export const autostartFile = (env: NodeJS.ProcessEnv, home: string): string => {
    const config = env.XDG_CONFIG_HOME;
    // The standard says to ignore a path that is not absolute.
    const folder = config && isAbsolute(config) ? config : join(home, ".config");
    return join(folder, "autostart", "dev.genosai.desktop.desktop");
};

/** A value of a desktop file takes a backslash only doubled. */
const value = (text: string): string => text.replaceAll("\\", "\\\\");

/** One argument of the Exec line: quoted, and "%" doubled so that it is not read as a field. */
const argument = (text: string): string =>
    value(`"${text.replace(/["`$\\]/g, "\\$&").replaceAll("%", "%%")}"`);

/** The file that starts `program` with `args` when the person logs in. */
export const autostartEntry = (program: string, args: readonly string[]): string =>
    [
        "[Desktop Entry]",
        "Type=Application",
        "Name=Genos",
        "Icon=dev.genosai.desktop",
        // The desktop skips the entry once the app is gone: removing a package leaves this file.
        `TryExec=${value(program)}`,
        `Exec=${[program, ...args].map(argument).join(" ")}`,
        "",
    ].join("\n");

/** Desktop settings tools switch an entry off with a line in it, rather than removing the file. */
export const isSwitchedOn = (entry: string): boolean =>
    !/^\s*(Hidden\s*=\s*true|X-GNOME-Autostart-enabled\s*=\s*false)\s*$/im.test(entry);

export const createAutostart = (file: string, program: string, args: readonly string[]) => ({
    enabled(): boolean {
        try {
            return isSwitchedOn(readFileSync(file, "utf8"));
        } catch {
            return false;
        }
    },
    set(on: boolean): void {
        try {
            if (!on) return rmSync(file, { force: true });
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, autostartEntry(program, args));
        } catch {
            // Settings shows what is there now, and says that the computer did not accept it.
        }
    },
});
