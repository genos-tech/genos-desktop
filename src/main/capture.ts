/**
 * One quick capture at a time: keep the text on disk, hand it to the signed-in Genos page,
 * and clear it only when the page says it was saved.
 */
import { randomUUID } from "node:crypto";

import {
    MAX_CAPTURE_LENGTH,
    type CaptureFailure,
    type CaptureKind,
    type CaptureResult,
    type Draft,
} from "../shared/protocol.js";
import type { Store } from "./store.js";
import type { PageResult } from "./validate.js";

export type CaptureRequest = Draft & { id: string };

export const createCapture = (options: {
    store: Pick<Store, "draft" | "saveDraft">;
    /** False when no signed-in page can take the request. */
    send: (request: CaptureRequest) => boolean;
    /** Why none can: no network, or nobody signed in yet. */
    unavailable?: () => "not-ready" | "offline";
    /** An answer that came after we stopped waiting. */
    onLate: (result: CaptureResult, kind: CaptureKind) => void;
    timeoutMs?: number;
    newId?: () => string;
}) => {
    const { store, send, onLate, timeoutMs = 20_000, newId = randomUUID } = options;
    const { unavailable = () => "not-ready" as const } = options;
    let pending: { id: string; draft: Draft; finish: (result: CaptureResult) => void } | null =
        null;
    let late: { id: string; draft: Draft } | null = null;

    /** Only the text that was sent is cleared: anything typed since stays. */
    const clear = (sent: Draft) => {
        const current = store.draft();
        if (current.text === sent.text) store.saveDraft({ kind: current.kind, text: "" });
    };

    const fail = (reason: CaptureFailure): CaptureResult => ({ ok: false, reason });

    return {
        get saving(): boolean {
            return pending !== null;
        },

        save(draft: Draft): Promise<CaptureResult> {
            if (pending) return Promise.resolve(fail("busy"));
            store.saveDraft(draft);
            const text = draft.text.trim();
            if (!text) return Promise.resolve(fail("empty"));
            if (text.length > MAX_CAPTURE_LENGTH) return Promise.resolve(fail("too-long"));

            // An answer to an earlier try no longer says anything about what is on screen.
            late = null;
            const id = newId();
            return new Promise((resolve) => {
                const timer = setTimeout(() => {
                    pending = null;
                    late = { id, draft };
                    resolve(fail("unconfirmed"));
                }, timeoutMs);
                pending = {
                    id,
                    draft,
                    finish: (result) => {
                        clearTimeout(timer);
                        pending = null;
                        if (result.ok) clear(draft);
                        resolve(result);
                    },
                };
                if (!send({ id, kind: draft.kind, text })) pending.finish(fail(unavailable()));
            });
        },

        /** The page's answer. One with an unknown id is ignored. */
        receive(result: PageResult): void {
            const answer: CaptureResult = result.ok
                ? { ok: true }
                : { ok: false, reason: result.reason };
            if (pending?.id === result.id) {
                pending.finish(answer);
            } else if (late?.id === result.id) {
                const { draft } = late;
                if (answer.ok) clear(draft);
                late = null;
                onLate(answer, draft.kind);
            }
        },

        /** The page reloaded or crashed with a save in flight. */
        pageLost(): void {
            pending?.finish(fail("unconfirmed"));
        },
    };
};
