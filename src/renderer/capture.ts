import type { CaptureKind, CaptureResult, CaptureState } from "../shared/protocol.js";
import { FAILURE_MESSAGES, OPEN_GENOS_HELPS, savedMessage } from "./messages.js";

const text = document.querySelector<HTMLTextAreaElement>("#text")!;
const status = document.querySelector<HTMLSpanElement>("#status")!;
const saveButton = document.querySelector<HTMLButtonElement>("#save")!;
const openButton = document.querySelector<HTMLButtonElement>("#open")!;
const kindButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-kind]")];

/** How long "Saved" stays before the window closes by itself. */
const CLOSE_AFTER_SAVE_MS = 900;

let kind: CaptureKind = "todo";
let saving = false;
let closing: number | undefined;

const show = (message: string, tone: "" | "ok" | "bad", offerGenos = false) => {
    status.textContent = message;
    status.className = tone;
    openButton.hidden = !offerGenos;
};

const setKind = (next: CaptureKind) => {
    kind = next;
    for (const button of kindButtons) {
        button.setAttribute("aria-checked", String(button.dataset.kind === next));
    }
    text.placeholder = next === "todo" ? "What needs doing?" : "Write a note…";
};

const setSaving = (next: boolean) => {
    saving = next;
    saveButton.disabled = next;
    saveButton.textContent = next ? "Saving…" : "Save";
    text.readOnly = next;
    for (const button of kindButtons) button.disabled = next;
};

const keep = () => void window.genosLocal.keepDraft(kind, text.value);

const restore = (state: CaptureState) => {
    window.clearTimeout(closing);
    setKind(state.draft.kind);
    setSaving(state.saving);
    // The words of the last failure stay until the text changes or it is saved.
    if (text.value !== state.draft.text) text.value = state.draft.text;
    if (!state.draft.text) show("", "");
    text.focus();
};

const done = (result: CaptureResult) => {
    setSaving(false);
    if (result.ok) {
        text.value = "";
        show(savedMessage(kind), "ok");
        closing = window.setTimeout(() => {
            show("", "");
            window.genosLocal.hide();
        }, CLOSE_AFTER_SAVE_MS);
    } else {
        show(FAILURE_MESSAGES[result.reason], "bad", OPEN_GENOS_HELPS.has(result.reason));
        text.focus();
    }
};

const save = async () => {
    if (saving) return;
    window.clearTimeout(closing);
    setSaving(true);
    show("Saving…", "");
    try {
        done(await window.genosLocal.save(kind, text.value));
    } catch {
        done({ ok: false, reason: "failed" });
    }
};

for (const button of kindButtons) {
    button.addEventListener("click", () => {
        setKind(button.dataset.kind as CaptureKind);
        keep();
        text.focus();
    });
}
saveButton.addEventListener("click", () => void save());
openButton.addEventListener("click", () => window.genosLocal.openGenos());

text.addEventListener("input", () => {
    window.clearTimeout(closing);
    show("", "");
    keep();
});

document.addEventListener("keydown", (event) => {
    // While an input method is composing (Japanese, Chinese…), Enter and Escape belong to it.
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
        event.preventDefault();
        window.genosLocal.hide();
    } else if (event.key === "Enter" && !event.shiftKey && event.target === text) {
        event.preventDefault();
        void save();
    } else if (event.key === "Tab" && !event.shiftKey && event.target === text) {
        event.preventDefault();
        if (!saving) {
            setKind(kind === "todo" ? "note" : "todo");
            keep();
        }
    }
});

window.genosLocal.onShown(restore);
window.genosLocal.onLate((result, sent) => {
    if (result.ok) {
        show(savedMessage(sent), "ok");
        void window.genosLocal.loadCapture().then((state) => (text.value = state.draft.text));
    } else {
        done(result);
    }
});
void window.genosLocal.loadCapture().then(restore);
