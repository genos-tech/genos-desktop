/** Electron accelerator strings: what a person may choose as the quick capture keys. */

/** Windows reads Ctrl+Alt as AltGr, which types a character on some keyboards: Shift is added. */
export const defaultShortcut = (platform: string | undefined): string =>
    platform === "win32" ? "Control+Shift+Alt+G" : "CommandOrControl+Alt+G";

// The app's own pages use this file too, and have no `process`.
export const DEFAULT_SHORTCUT = defaultShortcut(globalThis.process?.platform);

const MODIFIERS = ["CommandOrControl", "Command", "Control", "Super", "Alt", "Shift"] as const;
/** At least one of these, so that plain typing is never taken over. */
const STRONG_MODIFIERS = new Set(["CommandOrControl", "Command", "Control", "Super", "Alt"]);

const PUNCTUATION: Record<string, string> = {
    Backquote: "`",
    Backslash: "\\",
    BracketLeft: "[",
    BracketRight: "]",
    Comma: ",",
    Equal: "=",
    Minus: "-",
    Period: ".",
    Quote: "'",
    Semicolon: ";",
    Slash: "/",
};
const NAMED: Record<string, string> = {
    Space: "Space",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
};

const KEYS = new Set<string>([
    ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
    ...Object.values(PUNCTUATION),
    ...Object.values(NAMED),
    ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`),
]);

/** The keys of copy, paste, cut, undo, select all, quit and close: never taken system-wide. */
export const isEditingShortcut = (accelerator: string): boolean =>
    /^(CommandOrControl|Command|Control|Super)\+[ACQVWXZ]$/.test(accelerator);

export const isValidAccelerator = (value: unknown): value is string => {
    if (typeof value !== "string" || value.length > 60) return false;
    const parts = value.split("+");
    const key = parts.pop();
    if (key === undefined || !KEYS.has(key)) return false;
    if (new Set(parts).size !== parts.length) return false;
    if (!parts.every((part) => (MODIFIERS as readonly string[]).includes(part))) return false;
    return parts.some((part) => STRONG_MODIFIERS.has(part)) && !isEditingShortcut(value);
};

export type KeyPress = {
    /** The physical key: on a Mac, Option changes the character that `key` reports. */
    code: string;
    /** What that key types by itself on the person's keyboard layout, when the engine knows. */
    layoutKey?: string;
    metaKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
};

const keyName = ({ code, layoutKey }: KeyPress): string | null => {
    // Electron matches the character of the layout, not the US position of the key.
    const typed = layoutKey?.toUpperCase();
    if (typed?.length === 1 && KEYS.has(typed)) return typed;
    const letter = /^Key([A-Z])$/.exec(code)?.[1];
    if (letter) return letter;
    const digit = /^Digit([0-9])$/.exec(code)?.[1];
    if (digit) return digit;
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
    return PUNCTUATION[code] ?? NAMED[code] ?? null;
};

const combination = (press: KeyPress, isMac: boolean): string | null => {
    const key = keyName(press);
    if (!key) return null;
    const parts: string[] = [];
    if (press.metaKey) parts.push(isMac ? "Command" : "Super");
    if (press.ctrlKey) parts.push("Control");
    if (press.altKey) parts.push("Alt");
    if (press.shiftKey) parts.push("Shift");
    return [...parts, key].join("+");
};

/** The accelerator for a key press, or null while it is not a usable combination yet. */
export const acceleratorFromKeyPress = (press: KeyPress, isMac: boolean): string | null => {
    const accelerator = combination(press, isMac);
    return accelerator && isValidAccelerator(accelerator) ? accelerator : null;
};

/** True for a press that was refused because the keys belong to editing. */
export const isEditingPress = (press: KeyPress, isMac: boolean): boolean =>
    isEditingShortcut(combination(press, isMac) ?? "");

/** How the keys are written for a person. */
export const describeAccelerator = (accelerator: string, isMac: boolean): string => {
    const names: Record<string, string> = isMac
        ? {
              CommandOrControl: "⌘",
              Command: "⌘",
              Control: "⌃",
              Alt: "⌥",
              Shift: "⇧",
              Super: "⌘",
          }
        : { CommandOrControl: "Ctrl", Command: "Cmd", Control: "Ctrl", Super: "Super" };
    return accelerator
        .split("+")
        .map((part) => names[part] ?? part)
        .join(isMac ? " " : "+");
};
