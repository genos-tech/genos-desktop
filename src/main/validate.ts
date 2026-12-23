/** Every argument that arrives from a window is checked here before it is used. */
import {
    CAPTURE_KINDS,
    MAX_CAPTURE_LENGTH,
    PAGE_FAILURES,
    type CaptureKind,
    type Draft,
    type PageFailure,
} from "../shared/protocol.js";

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const isKind = (value: unknown): value is CaptureKind =>
    (CAPTURE_KINDS as readonly unknown[]).includes(value);

/** A draft may be empty, and longer than what can be saved: what was typed is kept. */
export const parseDraft = (value: unknown): Draft | null => {
    if (!isRecord(value) || !isKind(value.kind) || typeof value.text !== "string") return null;
    if (value.text.length > MAX_CAPTURE_LENGTH * 10) return null;
    return { kind: value.kind, text: value.text };
};

export type PageResult = { id: string; ok: true } | { id: string; ok: false; reason: PageFailure };

export const parsePageResult = (value: unknown): PageResult | null => {
    if (!isRecord(value) || typeof value.id !== "string" || value.id.length > 64) return null;
    if (value.ok === true) return { id: value.id, ok: true };
    if (value.ok !== false) return null;
    const reason = (PAGE_FAILURES as readonly unknown[]).includes(value.reason)
        ? (value.reason as PageFailure)
        : "failed";
    return { id: value.id, ok: false, reason };
};

export type Account = { name: string; email: string };
export type SignInAnswer = { id: string; ok: boolean; reason?: string; account?: Account };

/** Shown in a system dialog: no control or direction characters, and not endless. */
const shownText = (value: unknown, limit: number): string =>
    typeof value === "string"
        ? value
              .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "")
              .trim()
              .slice(0, limit)
        : "";

export const parseSignInAnswer = (value: unknown): SignInAnswer | null => {
    if (!isRecord(value) || typeof value.id !== "string" || value.id.length > 64) return null;
    if (typeof value.ok !== "boolean") return null;
    const answer: SignInAnswer = { id: value.id, ok: value.ok };
    if (!value.ok) {
        const reason = value.reason;
        answer.reason =
            typeof reason === "string" && /^[a-z_]{1,40}$/.test(reason) ? reason : "failed";
    }
    if (isRecord(value.account)) {
        const email = shownText(value.account.email, 254);
        if (email) answer.account = { name: shownText(value.account.name, 100), email };
    }
    return answer;
};

/** A count the page asks the app to show: a small whole number. */
export const parseCount = (value: unknown): number | null =>
    typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 100_000
        ? value
        : null;
