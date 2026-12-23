/**
 * The sound files. macOS plays a notification's sound by name, from the app itself or from the
 * person's Library/Sounds folder. A person's own sound is kept in the app's data folder; while it
 * is the chosen one, a copy lies in Library/Sounds under a name of the app's own.
 */
import { createHash } from "node:crypto";
import {
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { BUILT_IN_SOUNDS, type SoundChoice } from "../shared/sound.js";
import { isPlayableWav } from "../shared/wav.js";

/** Only names of this exact shape are ever removed from Library/Sounds. */
const COPY = /^Genos-notification-[0-9a-f]{8}\.wav$/;
/** Ten seconds in two channels, with room: nothing bigger is read back. */
const MAX_KEPT_BYTES = 2 * 1024 * 1024;

/** Written beside the file and then moved over it, so a crash leaves no half of a file. */
const write = (file: string, bytes: Uint8Array): void => {
    writeFileSync(`${file}.tmp`, bytes, { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
};

export const createSounds = (folders: {
    dataDir: string;
    /** The person's Library/Sounds. */
    soundsDir: string;
    /** Where the app's own sound files are. */
    builtInDir: string;
}) => {
    const { dataDir, soundsDir, builtInDir } = folders;
    const kept = join(dataDir, "notification-sound.wav");

    const own = (): Uint8Array | null => {
        try {
            const stat = statSync(kept);
            if (!stat.isFile() || stat.size > MAX_KEPT_BYTES) return null;
            const bytes = new Uint8Array(readFileSync(kept));
            return isPlayableWav(bytes) ? bytes : null;
        } catch {
            return null;
        }
    };

    const copyName = (bytes: Uint8Array) =>
        `Genos-notification-${createHash("sha256").update(bytes).digest("hex").slice(0, 8)}.wav`;

    const removeCopies = (except?: string) => {
        try {
            for (const name of readdirSync(soundsDir)) {
                if (COPY.test(name) && name !== except) rmSync(join(soundsDir, name));
            }
        } catch {
            // No such folder, or it cannot be changed: nothing of ours to take away.
        }
    };

    /** The copy's name once it is there, or nothing. */
    const place = (): string | undefined => {
        const bytes = own();
        if (!bytes) return undefined;
        const name = copyName(bytes);
        try {
            if (!existsSync(join(soundsDir, name))) {
                mkdirSync(soundsDir, { recursive: true });
                write(join(soundsDir, name), bytes);
            }
            return name;
        } catch {
            return undefined;
        }
    };

    return {
        /** Takes a new own sound. False, and the old one stays, if it cannot be kept. */
        keepOwn(bytes: Uint8Array): boolean {
            if (!isPlayableWav(bytes)) return false;
            try {
                mkdirSync(dataDir, { recursive: true });
                write(kept, bytes);
                return true;
            } catch {
                return false;
            }
        },

        /** True when there is no own sound that could be played. */
        ownProblem: (): boolean => own() === null,

        /** Why a notification would not get the own sound, or null. Puts the copy back if it can. */
        problem(): "missing" | "not-placed" | null {
            if (!own()) return "missing";
            return place() ? null : "not-placed";
        },

        /** Puts the copy in place while the own sound is chosen, and takes it away otherwise. */
        sync(choice: SoundChoice): void {
            removeCopies(choice === "own" ? place() : undefined);
        },

        /** What a notification asks macOS to play. Nothing means the computer's normal sound. */
        nameFor(choice: SoundChoice): string | undefined {
            if (choice === "own") return place();
            return BUILT_IN_SOUNDS.find(({ id }) => id === choice)?.file;
        },

        /** The sound itself, for the settings window to play. */
        read(choice: SoundChoice): Uint8Array | null {
            if (choice === "own") return own();
            const file = BUILT_IN_SOUNDS.find(({ id }) => id === choice)?.file;
            if (!file) return null;
            try {
                return new Uint8Array(readFileSync(join(builtInDir, file)));
            } catch {
                return null;
            }
        },
    };
};

export type Sounds = ReturnType<typeof createSounds>;
