import {
    acceleratorFromKeyPress,
    describeAccelerator,
    isEditingPress,
} from "../shared/accelerator.js";
import type { ShortcutChange, ShortcutState } from "../shared/protocol.js";

const keys = document.querySelector<HTMLElement>("#keys")!;
const status = document.querySelector<HTMLParagraphElement>("#status")!;
const change = document.querySelector<HTMLButtonElement>("#change")!;
const reset = document.querySelector<HTMLButtonElement>("#reset")!;

const TAKEN = "Another program already uses these keys.";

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

// Gone to another program while choosing: the old keys must work there.
window.addEventListener("blur", () => {
    if (recording) void setRecording(false);
});

void window.genosLocal.settings().then((next) => {
    render(next);
    if (!next.registered) show(`${TAKEN} Choose others.`, "bad");
});
