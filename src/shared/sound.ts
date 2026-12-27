/** The notification sound a person can choose. */

/**
 * The Genos sounds are made by scripts/make-notification-sounds.py, the other three by
 * scripts/make-sounds.mjs. In a packaged app they lie where macOS looks for sounds.
 */
export const BUILT_IN_SOUNDS = [
    { id: "genos-rise", label: "Genos Rise", file: "genos-rise.wav" },
    { id: "genos-bloom", label: "Genos Bloom", file: "genos-bloom.wav" },
    { id: "genos-drop", label: "Genos Drop", file: "genos-drop.wav" },
    { id: "genos-wood", label: "Genos Wood", file: "genos-wood.wav" },
    { id: "genos-glass", label: "Genos Glass", file: "genos-glass.wav" },
    { id: "genos-spark", label: "Genos Spark", file: "genos-spark.wav" },
    { id: "chime", label: "Chime", file: "classic-chime.wav" },
    { id: "drop", label: "Drop", file: "classic-drop.wav" },
    { id: "knock", label: "Knock", file: "classic-knock.wav" },
] as const;

export type BuiltInSound = (typeof BUILT_IN_SOUNDS)[number]["id"];

/** What plays for a person who never chose. */
export const DEFAULT_SOUND: BuiltInSound = "genos-rise";

/** "system" is the computer's normal notification sound; "own" is a file the person chose. */
export type SoundChoice = "system" | "none" | "own" | BuiltInSound;

export const isSoundChoice = (value: unknown): value is SoundChoice =>
    value === "system" ||
    value === "none" ||
    value === "own" ||
    BUILT_IN_SOUNDS.some(({ id }) => id === value);

export const MAX_SOUND_SECONDS = 10;
/** Of the file the person picks. Ten seconds of any usual format is well below it. */
export const MAX_SOUND_SOURCE_BYTES = 5 * 1024 * 1024;
/** What the app can read and turn into a sound macOS plays. */
export const SOUND_SOURCE_EXTENSIONS = ["wav", "mp3", "m4a", "aac", "ogg", "flac"];
/** A burst of messages is heard once. */
export const SOUND_GAP_MS = 2000;

/** Why a chosen file was not taken. */
export type SoundRefusal = "too-large" | "too-long" | "not-audio" | "not-saved";

export type PickedSound = { bytes: Uint8Array } | { error: SoundRefusal } | null;
