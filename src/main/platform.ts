/**
 * What Windows and Linux need that a Mac does not. Plain functions, so that each one can be
 * tested on any computer. None of them is used on a Mac.
 */
import { join } from "node:path";

/** Added to the command of the login item on Windows: the app then waits without its window. */
export const HIDDEN_SWITCH = "--hidden";

/** A link of the app's own scheme among the arguments the app was started with, or undefined. */
export const linkIn = (argv: readonly string[], scheme: string): string | undefined =>
    argv.find((argument) => argument.startsWith(`${scheme}:`));

export type SquirrelEvent = "install" | "updated" | "uninstall" | "obsolete";

/** The Windows installer starts the app to say what it is doing; the app answers and ends. */
export const squirrelEvent = (argv: readonly string[]): SquirrelEvent | null => {
    const found = /^--squirrel-(install|updated|uninstall|obsolete)$/.exec(argv[1] ?? "");
    return (found?.[1] as SquirrelEvent | undefined) ?? null;
};

/** The installer's own program, one folder above the folder of this version of the app. */
export const squirrelUpdater = (execPath: string): string =>
    join(execPath, "..", "..", "Update.exe");

/** What the installer is told to do with the Start menu and desktop shortcuts, if anything. */
export const squirrelShortcutArgs = (event: SquirrelEvent, execName: string): string[] | null => {
    if (event === "obsolete") return null;
    const what = event === "uninstall" ? "--removeShortcut" : "--createShortcut";
    return [`${what}=${execName}`];
};

/**
 * The login item on Windows. An installed app keeps each version in a folder of its own, so the
 * item names the small program above those folders, which starts the newest one.
 */
export const loginItem = (execPath: string, installed: boolean) => ({
    path: installed ? join(execPath, "..", "..", "Genos.exe") : execPath,
    args: [HIDDEN_SWITCH],
});
