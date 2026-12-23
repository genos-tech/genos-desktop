/** Electron accelerator strings: what a person may choose as the quick capture keys. */

export const DEFAULT_SHORTCUT = "CommandOrControl+Alt+G";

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

export const isValidAccelerator = (value: unknown): value is string => {
    if (typeof value !== "string" || value.length > 60) return false;
    const parts = value.split("+");
    const key = parts.pop();
    if (key === undefined || !KEYS.has(key)) return false;
    if (new Set(parts).size !== parts.length) return false;
    if (!parts.every((part) => (MODIFIERS as readonly string[]).includes(part))) return false;
    return parts.some((part) => STRONG_MODIFIERS.has(part));
};

export type KeyPress = {
    /** The physical key: on a Mac, Option changes the character that `key` reports. */
    code: string;
    metaKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
};

const keyName = (code: string): string | null => {
    const letter = /^Key([A-Z])$/.exec(code)?.[1];
    if (letter) return letter;
    const digit = /^Digit([0-9])$/.exec(code)?.[1];
    if (digit) return digit;
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
    return PUNCTUATION[code] ?? NAMED[code] ?? null;
};

/** The accelerator for a key press, or null while it is not a usable combination yet. */
export const acceleratorFromKeyPress = (press: KeyPress, isMac: boolean): string | null => {
    const key = keyName(press.code);
    if (!key) return null;
    const parts: string[] = [];
    if (press.metaKey) parts.push(isMac ? "Command" : "Super");
    if (press.ctrlKey) parts.push("Control");
    if (press.altKey) parts.push("Alt");
    if (press.shiftKey) parts.push("Shift");
    const accelerator = [...parts, key].join("+");
    return isValidAccelerator(accelerator) ? accelerator : null;
};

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
