import { describe, expect, it } from "vitest";

import { createShortcut } from "../../src/main/shortcut.js";
import {
    DEFAULT_SHORTCUT,
    acceleratorFromKeyPress,
    defaultShortcut,
    describeAccelerator,
    isValidAccelerator,
} from "../../src/shared/accelerator.js";

/** A system where `taken` keys belong to another program. */
const system = (taken: string[] = []) => {
    const held = new Set<string>();
    return {
        held,
        api: {
            register: (accelerator: string) => {
                if (taken.includes(accelerator)) return false;
                held.add(accelerator);
                return true;
            },
            unregister: (accelerator: string) => void held.delete(accelerator),
        },
    };
};

describe("the shortcut", () => {
    it("registers the saved keys", () => {
        const { api, held } = system();
        const shortcut = createShortcut(api, "Control+Alt+J", () => {});
        expect(shortcut.start()).toBe(true);
        expect([...held]).toEqual(["Control+Alt+J"]);
    });

    it("says when another program has them", () => {
        const { api } = system(["CommandOrControl+Alt+G"]);
        const shortcut = createShortcut(api, "CommandOrControl+Alt+G", () => {});
        expect(shortcut.start()).toBe(false);
        expect(shortcut.registered).toBe(false);
    });

    it("keeps the old keys when the new ones are taken", () => {
        const { api, held } = system(["Control+Alt+J"]);
        const shortcut = createShortcut(api, "Control+Alt+K", () => {});
        shortcut.start();
        expect(shortcut.change("Control+Alt+J")).toBe("taken");
        expect(shortcut.current).toBe("Control+Alt+K");
        expect([...held]).toEqual(["Control+Alt+K"]);
    });

    it("moves to new keys and lets the old ones go", () => {
        const { api, held } = system();
        const shortcut = createShortcut(api, "Control+Alt+K", () => {});
        shortcut.start();
        expect(shortcut.change("Control+Alt+J")).toBe("ok");
        expect([...held]).toEqual(["Control+Alt+J"]);
    });

    it("lets go while new keys are being pressed", () => {
        const { api, held } = system();
        const shortcut = createShortcut(api, "Control+Alt+K", () => {});
        shortcut.start();
        shortcut.pause();
        expect(held.size).toBe(0);
        shortcut.start();
        expect(held.size).toBe(1);
    });

    it("refuses what is not a shortcut", () => {
        const { api } = system();
        const shortcut = createShortcut(api, "nonsense", () => {});
        expect(shortcut.current).toBe(DEFAULT_SHORTCUT);
        expect(shortcut.change("G")).toBe("invalid");
        expect(shortcut.change("Shift+G")).toBe("invalid");
    });

    it("does not fail when the system throws", () => {
        const shortcut = createShortcut(
            {
                register: () => {
                    throw new Error("bad accelerator");
                },
                unregister: () => {},
            },
            "Control+Alt+K",
            () => {}
        );
        expect(shortcut.start()).toBe(false);
    });
});

describe("keys", () => {
    it("need a modifier and one known key", () => {
        for (const value of ["Control+J", "Alt+Space", "Command+Shift+F5", "Super+/"]) {
            expect(isValidAccelerator(value), value).toBe(true);
        }
        for (const value of ["A", "Shift+A", "Control", "Control+Control+A", "Hyper+A", 3]) {
            expect(isValidAccelerator(value), String(value)).toBe(false);
        }
    });

    it("are read from the physical key, as Option changes the character on a Mac", () => {
        const press = {
            code: "KeyG",
            metaKey: true,
            ctrlKey: false,
            altKey: true,
            shiftKey: false,
        };
        expect(acceleratorFromKeyPress(press, true)).toBe("Command+Alt+G");
        expect(acceleratorFromKeyPress(press, false)).toBe("Super+Alt+G");
        expect(acceleratorFromKeyPress({ ...press, code: "MetaLeft" }, true)).toBeNull();
        expect(
            acceleratorFromKeyPress({ ...press, metaKey: false, altKey: false }, true)
        ).toBeNull();
    });

    it("start as Ctrl+Shift+Alt+G on Windows, and as before elsewhere", () => {
        expect(describeAccelerator(defaultShortcut("win32"), false)).toBe("Ctrl+Shift+Alt+G");
        expect(describeAccelerator(defaultShortcut("linux"), false)).toBe("Ctrl+Alt+G");
        expect(describeAccelerator(defaultShortcut("darwin"), true)).toBe("⌘ ⌥ G");
        expect(isValidAccelerator(defaultShortcut("win32"))).toBe(true);
    });

    it("are written as a person knows them", () => {
        expect(describeAccelerator("CommandOrControl+Alt+G", true)).toBe("⌘ ⌥ G");
        expect(describeAccelerator("CommandOrControl+Alt+G", false)).toBe("Ctrl+Alt+G");
    });
});

describe("keys on other keyboard layouts and editing keys", () => {
    const press = (code: string, layoutKey?: string) => ({
        code,
        layoutKey,
        metaKey: false,
        ctrlKey: true,
        altKey: true,
        shiftKey: false,
    });

    it("takes the character the layout types, not the US position", () => {
        // AZERTY: the key in the US "Q" position types "a".
        expect(acceleratorFromKeyPress(press("KeyQ", "a"), false)).toBe("Control+Alt+A");
        expect(acceleratorFromKeyPress(press("Semicolon", "m"), false)).toBe("Control+Alt+M");
    });

    it("falls back to the position where the layout types something else", () => {
        expect(acceleratorFromKeyPress(press("Digit1", "&"), false)).toBe("Control+Alt+1");
        expect(acceleratorFromKeyPress(press("KeyA", "ф"), false)).toBe("Control+Alt+A");
        expect(acceleratorFromKeyPress(press("KeyA"), false)).toBe("Control+Alt+A");
    });

    it.each(["CommandOrControl+C", "Command+V", "Control+X", "Command+Q", "Command+W"])(
        "never takes %s",
        (keys) => {
            expect(isValidAccelerator(keys)).toBe(false);
        }
    );

    it("allows those letters with a second modifier", () => {
        expect(isValidAccelerator("Command+Shift+V")).toBe(true);
    });
});
