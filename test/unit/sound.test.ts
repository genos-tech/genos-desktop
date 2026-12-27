/** The notification sound: the file that may be a sound, the copy macOS plays, and when it plays. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { createNotifier, type ShownNotification } from "../../src/main/notifier.js";
import { createSounds } from "../../src/main/sounds.js";
import { createStore } from "../../src/main/store.js";
import { parseNotification } from "../../src/main/validate.js";
import { BUILT_IN_SOUNDS, DEFAULT_SOUND, MAX_SOUND_SECONDS } from "../../src/shared/sound.js";
import { encodeWav, isPlayableWav } from "../../src/shared/wav.js";

const ASSETS = join(import.meta.dirname, "..", "..", "assets", "sounds");

const tone = (seconds: number, channels = 1, rate = 44_100) =>
    encodeWav(
        Array.from({ length: channels }, () =>
            Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => Math.sin(i / 20))
        ),
        rate
    );

const setUp = () => {
    const root = mkdtempSync(join(tmpdir(), "genos-desktop-sound-"));
    const dataDir = join(root, "data");
    const soundsDir = join(root, "Library", "Sounds");
    mkdirSync(dataDir);
    const sounds = createSounds({ dataDir, soundsDir, builtInDir: ASSETS });
    const listed = () => (existsSync(soundsDir) ? readdirSync(soundsDir).sort() : []);
    return { sounds, dataDir, soundsDir, listed };
};

describe("a sound file", () => {
    it("is written as a WAV that is accepted, in one or two channels", () => {
        expect(isPlayableWav(tone(1))).toBe(true);
        expect(isPlayableWav(tone(MAX_SOUND_SECONDS, 2))).toBe(true);
    });

    it("is refused when it is too long, cut off, empty or not a WAV", () => {
        expect(isPlayableWav(tone(MAX_SOUND_SECONDS + 0.5))).toBe(false);
        expect(isPlayableWav(tone(1).slice(0, 100))).toBe(false);
        expect(isPlayableWav(tone(0))).toBe(false);
        expect(isPlayableWav(new TextEncoder().encode("not audio at all".repeat(10)))).toBe(false);
        const float = tone(1);
        float[20] = 3; // another format than plain samples
        expect(isPlayableWav(float)).toBe(false);
    });

    it("comes with the app: small, short, and one for every built-in sound", () => {
        expect(BUILT_IN_SOUNDS.length).toBeGreaterThan(1);
        for (const { file } of BUILT_IN_SOUNDS) {
            const bytes = readFileSync(join(ASSETS, file));
            expect(isPlayableWav(bytes)).toBe(true);
            expect(bytes.length).toBeLessThan(100_000);
        }
    });
});

describe("what macOS is asked to play", () => {
    it("is nothing special for the normal sound, and the file's name for a built-in one", () => {
        const { sounds, listed } = setUp();
        expect(sounds.nameFor("system")).toBeUndefined();
        expect(sounds.nameFor("chime")).toBe("classic-chime.wav");
        expect(sounds.nameFor("genos-rise")).toBe("genos-rise.wav");
        expect(listed()).toEqual([]);
    });

    it("is a copy of the person's own file in the folder macOS looks in, only while chosen", () => {
        const { sounds, soundsDir, listed } = setUp();
        const mine = tone(1);
        expect(sounds.keepOwn(mine)).toBe(true);
        sounds.sync("own");
        const [copy] = listed();
        expect(copy).toMatch(/^Genos-notification-[0-9a-f]{8}\.wav$/);
        expect(sounds.nameFor("own")).toBe(copy);
        expect(new Uint8Array(readFileSync(join(soundsDir, copy!)))).toEqual(mine);

        // Removed by hand: written again from the app's own copy.
        rmSync(join(soundsDir, copy!));
        expect(sounds.nameFor("own")).toBe(copy);
        expect(listed()).toEqual([copy]);

        // Another file has another name, since macOS remembers sounds by name.
        expect(sounds.keepOwn(tone(2))).toBe(true);
        sounds.sync("own");
        expect(listed()).toHaveLength(1);
        expect(listed()[0]).not.toBe(copy);

        sounds.sync("chime");
        expect(listed()).toEqual([]);
        expect(sounds.ownProblem()).toBe(false);
    });

    it("leaves the person's other sounds alone", () => {
        const { sounds, soundsDir, listed } = setUp();
        mkdirSync(soundsDir, { recursive: true });
        for (const name of ["Mine.aiff", "Genos-notification-mine.wav"]) {
            writeFileSync(join(soundsDir, name), "x");
        }
        sounds.keepOwn(tone(1));
        sounds.sync("own");
        sounds.sync("system");
        expect(listed()).toEqual(["Genos-notification-mine.wav", "Mine.aiff"]);
    });

    it("falls back to the normal sound when the own file is missing or damaged", () => {
        const { sounds, dataDir } = setUp();
        expect(sounds.nameFor("own")).toBeUndefined();
        expect(sounds.ownProblem()).toBe(true);
        sounds.keepOwn(tone(1));
        writeFileSync(join(dataDir, "notification-sound.wav"), "damaged");
        expect(sounds.nameFor("own")).toBeUndefined();
        expect(sounds.ownProblem()).toBe(true);
    });

    it("says when the copy cannot be put where macOS looks", () => {
        const { sounds, soundsDir } = setUp();
        sounds.keepOwn(tone(1));
        expect(sounds.problem()).toBeNull();
        rmSync(soundsDir, { recursive: true });
        // A file where the folder should be: nothing can be written there.
        writeFileSync(soundsDir, "x");
        expect(sounds.problem()).toBe("not-placed");
        expect(sounds.nameFor("own")).toBeUndefined();
    });

    it("does not keep a file that could not be played", () => {
        const { sounds, dataDir } = setUp();
        expect(sounds.keepOwn(tone(MAX_SOUND_SECONDS + 1))).toBe(false);
        expect(existsSync(join(dataDir, "notification-sound.wav"))).toBe(false);
    });
});

describe("the choice", () => {
    const stored = (content: string) => {
        const directory = mkdtempSync(join(tmpdir(), "genos-desktop-test-"));
        writeFileSync(join(directory, "settings.json"), content);
        return createStore(directory);
    };

    it("is the Genos default until one is made, also after other settings are saved", () => {
        const directory = mkdtempSync(join(tmpdir(), "genos-desktop-test-"));
        expect(createStore(directory).settings().sound).toBe(DEFAULT_SOUND);
        createStore(directory).saveSettings({ notifications: false });
        expect(createStore(directory).settings().chosenSound).toBeNull();
        expect(readFileSync(join(directory, "settings.json"), "utf8")).not.toContain("genos-");
    });

    it("is kept, also the computer's normal sound", () => {
        const directory = mkdtempSync(join(tmpdir(), "genos-desktop-test-"));
        createStore(directory).saveSettings({ sound: "system" });
        createStore(directory).saveSettings({ notifications: false });
        expect(createStore(directory).settings().sound).toBe("system");
        createStore(directory).saveSettings({ sound: "own", ownSoundName: "bell.mp3" });
        expect(createStore(directory).settings()).toMatchObject({
            sound: "own",
            ownSoundName: "bell.mp3",
        });
    });

    it("of an earlier app stays, and its normal sound, written for everyone, counts as none", () => {
        for (const sound of ["chime", "none", "own"]) {
            expect(stored(`{"sound":"${sound}"}`).settings().sound).toBe(sound);
        }
        expect(stored('{"sound":"system"}').settings().sound).toBe(DEFAULT_SOUND);
        const store = stored('{"sound":"drop"}');
        store.saveSettings({ notifications: true });
        expect(store.settings().sound).toBe("drop");
    });

    it("counts as none when it is nothing known", () => {
        expect(stored('{"chosenSound":"../etc","ownSoundName":7}').settings()).toMatchObject({
            sound: DEFAULT_SOUND,
            ownSoundName: null,
        });
    });
});

describe("a notification the page hands over", () => {
    const icon = "data:image/png;base64,iVBORw0KGgo=";

    it("keeps its words, its tag and a small picture", () => {
        expect(parseNotification({ id: "chat:1", title: "Ann", body: "Hi\nthere", icon })).toEqual({
            id: "chat:1",
            title: "Ann",
            body: "Hi\nthere",
            icon,
        });
    });

    it("is cut to size, and takes no address or other kind of picture", () => {
        const parsed = parseNotification({
            id: "x",
            title: "t".repeat(1000),
            body: 5,
            icon: "https://example.com/a.png",
            sound: "/etc/passwd",
        });
        expect(parsed).toEqual({ id: "x", title: "t".repeat(200), body: "", icon: undefined });
        expect(parseNotification({ id: "x", title: "" })?.title).toBe("Genos");
        expect(parseNotification({ id: "x" })).toBeNull();
        expect(parseNotification({ id: 1, title: "a" })).toBeNull();
        expect(parseNotification({ id: "i".repeat(300), title: "a" })).toBeNull();
        expect(parseNotification(null)).toBeNull();
    });
});

describe("notifications with a sound", () => {
    const setUpNotifier = (choice: () => Parameters<typeof sounds.nameFor>[0]) => {
        const shown: { id: string; silent: boolean; sound?: string }[] = [];
        const clicked: string[] = [];
        const made: (() => void)[] = [];
        let now = 0;
        const notifier = createNotifier({
            create: (options): ShownNotification => ({
                show: () => {
                    shown.push({ id: options.id, silent: options.silent, sound: options.sound });
                },
                close: () => {},
                on: (_event, listener) => made.push(listener),
            }),
            choice,
            soundName: (chosen) => sounds.nameFor(chosen),
            clicked: (id) => clicked.push(id),
            now: () => now,
        });
        const send = (id: string) => notifier.show({ id, title: "Ann", body: "Hi" });
        return { send, shown, clicked, made, at: (time: number) => (now = time) };
    };
    const { sounds } = setUp();

    it("plays the chosen sound, at most once in two seconds", () => {
        const { send, shown, at } = setUpNotifier(() => "chime");
        send("a");
        at(500);
        send("b");
        at(1999);
        send("c");
        at(2000);
        send("d");
        expect(shown.map(({ silent, sound }) => [silent, sound])).toEqual([
            [false, "classic-chime.wav"],
            [true, undefined],
            [true, undefined],
            [false, "classic-chime.wav"],
        ]);
    });

    it("leaves the sound to macOS for the normal one, and is silent for no sound", () => {
        let choice: "system" | "none" = "none";
        const { send, shown } = setUpNotifier(() => choice);
        send("a");
        choice = "system";
        send("b");
        // The silent one did not count against the gap.
        expect(shown).toEqual([
            { id: "a", silent: true, sound: undefined },
            { id: "b", silent: false, sound: undefined },
        ]);
    });

    it("tells which one was clicked", () => {
        const { send, clicked, made } = setUpNotifier(() => "system");
        send("a");
        send("b");
        made[0]!();
        expect(clicked).toEqual(["a"]);
    });
});
