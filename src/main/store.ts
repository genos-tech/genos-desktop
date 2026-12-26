/** Small JSON files in the app's own data folder. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { DEFAULT_SHORTCUT, isValidAccelerator } from "../shared/accelerator.js";
import { isMediaAnswer, type Draft, type MediaAnswer } from "../shared/protocol.js";
import { isSoundChoice, type SoundChoice } from "../shared/sound.js";
import { parseDraft } from "./validate.js";

export type Bounds = { width: number; height: number; x?: number; y?: number };
export type Settings = {
    shortcut: string;
    notifications: boolean;
    sound: SoundChoice;
    /** The name of the file the person chose as their own sound, to show it. */
    ownSoundName: string | null;
    media: MediaAnswer;
    /** The one question about moving into the Applications folder was asked. */
    askedToMove: boolean;
    bounds?: Bounds;
};

const read = (file: string): unknown => {
    try {
        return JSON.parse(readFileSync(file, "utf8"));
    } catch {
        return null;
    }
};

/** Written beside the file and then moved over it, so a crash leaves the old one whole. */
const write = (file: string, value: unknown): void => {
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.tmp`;
    writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
    renameSync(temporary, file);
};

const parseBounds = (value: unknown): Bounds | undefined => {
    if (typeof value !== "object" || value === null) return undefined;
    const { width, height, x, y } = value as Record<string, unknown>;
    if (!Number.isInteger(width) || !Number.isInteger(height)) return undefined;
    const bounds: Bounds = { width: width as number, height: height as number };
    if (Number.isInteger(x) && Number.isInteger(y)) {
        bounds.x = x as number;
        bounds.y = y as number;
    }
    return bounds;
};

export const createStore = (directory: string) => {
    const settingsFile = join(directory, "settings.json");
    const draftFile = join(directory, "quick-capture-draft.json");
    const ownerFile = join(directory, "session-owner.json");
    return {
        settings(): Settings {
            const value = read(settingsFile) as Partial<Settings> | null;
            return {
                shortcut: isValidAccelerator(value?.shortcut) ? value.shortcut : DEFAULT_SHORTCUT,
                notifications: value?.notifications !== false,
                sound: isSoundChoice(value?.sound) ? value.sound : "system",
                ownSoundName:
                    typeof value?.ownSoundName === "string"
                        ? value.ownSoundName.slice(0, 200)
                        : null,
                media: isMediaAnswer(value?.media) ? value.media : "ask",
                askedToMove: value?.askedToMove === true,
                bounds: parseBounds(value?.bounds),
            };
        },
        saveSettings(change: Partial<Settings>): void {
            write(settingsFile, { ...this.settings(), ...change });
        },
        draft(): Draft {
            return parseDraft(read(draftFile)) ?? { kind: "todo", text: "" };
        },
        saveDraft(draft: Draft): void {
            write(draftFile, draft);
        },
        /** The id of the person who was signed in last. */
        owner(): string | null {
            const id = (read(ownerFile) as { id?: unknown } | null)?.id;
            return typeof id === "string" ? id : null;
        },
        saveOwner(id: string): void {
            write(ownerFile, { id });
        },
    };
};

export type Store = ReturnType<typeof createStore>;
