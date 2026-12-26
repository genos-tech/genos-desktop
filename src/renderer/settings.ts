import {
    acceleratorFromKeyPress,
    describeAccelerator,
    isEditingPress,
} from "../shared/accelerator.js";
import type {
    AppSettings,
    MediaAnswer,
    ShortcutChange,
    ShortcutState,
    SoundState,
} from "../shared/protocol.js";
import { BUILT_IN_SOUNDS, type SoundChoice } from "../shared/sound.js";
import { playSound, REFUSALS, toSoundFile } from "./sound.js";

const keys = document.querySelector<HTMLElement>("#keys")!;
const status = document.querySelector<HTMLParagraphElement>("#status")!;
const change = document.querySelector<HTMLButtonElement>("#change")!;
const reset = document.querySelector<HTMLButtonElement>("#reset")!;

const login = document.querySelector<HTMLInputElement>("#login")!;
const notifications = document.querySelector<HTMLInputElement>("#notifications")!;

const sound = document.querySelector<HTMLSelectElement>("#sound")!;
const media = document.querySelector<HTMLSelectElement>("#media")!;

const TAKEN = "Another program already uses these keys.";
const MISSING = "Your sound file is missing.";
const SOUND_PROBLEMS = {
    missing: `${MISSING} The normal sound plays.`,
    "not-placed": "Your sound could not be put in Library/Sounds. The normal sound plays.",
};
/** The entry of the sound list that opens the file dialog. */
const CHOOSE = "choose";

let state: ShortcutState;
let recording = false;
/** Which character each key types on this keyboard. */
let layout: ReadonlyMap<string, string> | undefined;

const { keyboard } = navigator as Navigator & {
    keyboard?: { getLayoutMap(): Promise<ReadonlyMap<string, string>> };
};

const show = (message: string, tone: "" | "ok" | "bad") => {
    status.textContent = message;
    status.className = tone;
};

const render = (next: ShortcutState) => {
    state = next;
    keys.textContent = describeAccelerator(next.shortcut, next.isMac);
    keys.classList.toggle("off", !next.registered);
    reset.disabled = next.isDefault && next.registered;
};

const setRecording = async (next: boolean) => {
    recording = next;
    change.textContent = next ? "Cancel" : "Change";
    keys.classList.toggle("recording", next);
    if (next) {
        keys.textContent = "Press the new keys…";
        show("", "");
    } else {
        render(state);
    }
    await window.genosLocal.setRecording(next);
    if (next) layout = await keyboard?.getLayoutMap().catch(() => undefined);
};

const applied = (result: ShortcutChange) => {
    render(result);
    if (result.error === "taken") {
        show(
            result.registered ? `${TAKEN} Your old keys are kept.` : `${TAKEN} Choose others.`,
            "bad"
        );
    } else if (result.error === "invalid") {
        show("Use ⌘, Ctrl or Alt with another key.", "bad");
    } else {
        show("✓ Saved", "ok");
    }
};

change.addEventListener("click", () => void setRecording(!recording));
reset.addEventListener("click", () => {
    void (async () => {
        if (recording) await setRecording(false);
        applied(await window.genosLocal.resetShortcut());
    })();
});

document.addEventListener("keydown", (event) => {
    if (!recording) return;
    event.preventDefault();
    if (event.key === "Escape") {
        void setRecording(false);
        return;
    }
    const press = {
        code: event.code,
        layoutKey: layout?.get(event.code),
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
    };
    const accelerator = acceleratorFromKeyPress(press, state.isMac);
    if (!accelerator) {
        if (isEditingPress(press, state.isMac)) {
            show("Those keys are for editing. Choose others.", "bad");
        }
        return;
    }
    recording = false;
    change.textContent = "Change";
    keys.classList.remove("recording");
    void window.genosLocal.setShortcut(accelerator).then(applied);
});

const soundOptions = ({ choice, ownName }: SoundState) => {
    const entries: [string, string][] = [
        ["system", "Mac's normal sound"],
        ...BUILT_IN_SOUNDS.map(({ id, label }): [string, string] => [id, label]),
        ["none", "No sound"],
        ...(ownName ? [["own", `Your file: ${ownName}`] as [string, string]] : []),
        [CHOOSE, "Choose a file…"],
    ];
    sound.replaceChildren(...entries.map(([value, label]) => new Option(label, value)));
    sound.value = choice;
    sound.title = choice === "own" && ownName ? ownName : "";
};

const options = (next: AppSettings) => {
    document.querySelector<HTMLElement>("#sound-row")!.hidden = next.sound === null;
    if (next.sound) soundOptions(next.sound);
    document.querySelector<HTMLElement>("#media-row")!.hidden = next.media === null;
    if (next.media) media.value = next.media;
    document.querySelector<HTMLElement>("#login-row")!.hidden = next.startAtLogin === null;
    login.checked = next.startAtLogin === true;
    notifications.checked = next.notifications;
};

/** Shows what the app now has, which is not always what was asked. */
const set = (box: HTMLInputElement, apply: (on: boolean) => Promise<AppSettings>) =>
    box.addEventListener("change", () => {
        const asked = box.checked;
        void apply(asked).then((next) => {
            options(next);
            if (box.checked === asked) show("✓ Saved", "ok");
            else show("Your computer did not accept this.", "bad");
        });
    });
set(login, (on) => window.genosLocal.setStartAtLogin(on));
set(notifications, (on) => window.genosLocal.setNotifications(on));

media.addEventListener("change", () => {
    const asked = media.value;
    void window.genosLocal.setMedia(asked as MediaAnswer).then((next) => {
        options(next);
        if (next.media === asked) show("✓ Saved", "ok");
        else show("Your computer did not accept this.", "bad");
    });
});

/** Plays what is chosen, once. */
const hear = async (choice: SoundChoice) => {
    if (choice === "none") return;
    if (choice !== "system") {
        const bytes = await window.genosLocal.soundData();
        if (bytes) await playSound(bytes);
        return;
    }
    const result = await window.genosLocal.testSound();
    if (result === "failed") show("Your Mac did not show the test notification.", "bad");
    if (result === "off") show("✓ Saved. Notifications are off.", "ok");
};

const chooseFile = async () => {
    const picked = await window.genosLocal.chooseSound();
    if (!picked) return;
    if ("error" in picked) return show(REFUSALS[picked.error], "bad");
    const converted = await toSoundFile(picked.bytes);
    if ("error" in converted) return show(REFUSALS[converted.error], "bad");
    const next = await window.genosLocal.saveSound(converted.wav);
    options(next);
    if (next.error) return show(REFUSALS[next.error], "bad");
    if (next.sound?.problem) return show(SOUND_PROBLEMS[next.sound.problem], "bad");
    show("✓ Saved", "ok");
    await hear("own");
};

sound.addEventListener("change", () => {
    const asked = sound.value;
    show("", "");
    void (async () => {
        if (asked === CHOOSE) {
            await chooseFile();
            // Cancelled or refused: the list shows what is still chosen.
            options(await window.genosLocal.settings());
            return;
        }
        const next = await window.genosLocal.setSound(asked as SoundChoice);
        options(next);
        if (next.sound?.choice !== asked) return show(`${MISSING} Nothing changed.`, "bad");
        if (next.sound.problem) return show(SOUND_PROBLEMS[next.sound.problem], "bad");
        show("✓ Saved", "ok");
        await hear(asked as SoundChoice);
    })();
});

// Gone to another program while choosing: the old keys must work there.
window.addEventListener("blur", () => {
    if (recording) void setRecording(false);
});

void window.genosLocal.settings().then((next) => {
    render(next);
    options(next);
    if (!next.registered) show(`${TAKEN} Choose others.`, "bad");
    else if (next.sound?.problem) show(SOUND_PROBLEMS[next.sound.problem], "bad");
});
