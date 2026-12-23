import { MAX_CAPTURE_LENGTH, type CaptureFailure, type CaptureKind } from "../shared/protocol.js";

export const savedMessage = (kind: CaptureKind): string =>
    kind === "todo" ? "✓ Saved to your to-dos" : "✓ Saved to My Notes";

export const FAILURE_MESSAGES: Record<CaptureFailure, string> = {
    "not-ready": "Not saved. Open Genos and sign in. Your text is kept.",
    "signed-out": "Not saved. You are signed out. Your text is kept.",
    offline: "Not saved. No connection. Your text is kept.",
    limit: "Not saved. Your plan's limit is reached. Your text is kept.",
    failed: "Not saved. Try again. Your text is kept.",
    unconfirmed: "No answer. Check Genos before saving again. Your text is kept.",
    empty: "Type something first.",
    "too-long": `Too long: ${MAX_CAPTURE_LENGTH.toLocaleString("en")} characters at most.`,
    busy: "Still saving…",
};

/** Failures that opening Genos can help with. */
export const OPEN_GENOS_HELPS: ReadonlySet<CaptureFailure> = new Set([
    "not-ready",
    "signed-out",
    "unconfirmed",
    "limit",
]);
