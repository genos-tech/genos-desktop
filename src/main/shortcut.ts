/** The system-wide quick capture keys. */
import { DEFAULT_SHORTCUT, isValidAccelerator } from "../shared/accelerator.js";

export type ShortcutApi = {
    register(accelerator: string, callback: () => void): boolean;
    unregister(accelerator: string): void;
};

export const createShortcut = (api: ShortcutApi, initial: string, onPress: () => void) => {
    let current = isValidAccelerator(initial) ? initial : DEFAULT_SHORTCUT;
    let registered = false;

    /** False when the system refuses, usually because another program has the keys. */
    const claim = (accelerator: string): boolean => {
        try {
            return api.register(accelerator, onPress);
        } catch {
            return false;
        }
    };
    const release = () => {
        if (registered) api.unregister(current);
        registered = false;
    };

    return {
        get current() {
            return current;
        },
        get registered() {
            return registered;
        },
        start(): boolean {
            release();
            registered = claim(current);
            return registered;
        },
        /** While the person presses keys in settings, the old ones must not fire. */
        pause: release,
        /** The old keys stay when the new ones cannot be had. */
        change(next: string): "ok" | "invalid" | "taken" {
            if (!isValidAccelerator(next)) return "invalid";
            release();
            if (claim(next)) {
                current = next;
                registered = true;
                return "ok";
            }
            registered = claim(current);
            return "taken";
        },
    };
};
