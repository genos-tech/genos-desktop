import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Draft } from "../../src/shared/protocol.js";
import { createCapture, type CaptureRequest } from "../../src/main/capture.js";
import { DEFAULT_SHORTCUT } from "../../src/shared/accelerator.js";
import { createStore } from "../../src/main/store.js";
import { parseDraft, parsePageResult } from "../../src/main/validate.js";
import { MAX_CAPTURE_LENGTH } from "../../src/shared/protocol.js";

const folder = () => mkdtempSync(join(tmpdir(), "genos-desktop-test-"));

const setUp = (ready = true) => {
    const directory = folder();
    const store = createStore(directory);
    const sent: CaptureRequest[] = [];
    const onLate = vi.fn();
    let count = 0;
    const capture = createCapture({
        store,
        send: (request) => {
            if (ready) sent.push(request);
            return ready;
        },
        onLate,
        timeoutMs: 1000,
        newId: () => `id-${++count}`,
    });
    return { capture, store, sent, onLate, directory };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("quick capture", () => {
    it("keeps the text on disk, sends it, and clears it once the page says it is saved", async () => {
        const { capture, store, sent } = setUp();
        const result = capture.save({ kind: "todo", text: "  Buy milk  " });
        expect(sent).toEqual([{ id: "id-1", kind: "todo", text: "Buy milk" }]);
        expect(store.draft().text).toBe("  Buy milk  ");
        capture.receive({ id: "id-1", ok: true });
        await expect(result).resolves.toEqual({ ok: true });
        expect(store.draft()).toEqual({ kind: "todo", text: "" });
    });

    it.each(["signed-out", "offline", "limit", "failed"] as const)(
        "keeps the text when the page answers %s",
        async (reason) => {
            const { capture, store } = setUp();
            const result = capture.save({ kind: "note", text: "An idea" });
            capture.receive({ id: "id-1", ok: false, reason });
            await expect(result).resolves.toEqual({ ok: false, reason });
            expect(store.draft()).toEqual({ kind: "note", text: "An idea" });
        }
    );

    it("keeps the text when no page can take it", async () => {
        const { capture, store } = setUp(false);
        await expect(capture.save({ kind: "todo", text: "Call" })).resolves.toEqual({
            ok: false,
            reason: "not-ready",
        });
        expect(store.draft().text).toBe("Call");
        expect(capture.saving).toBe(false);
    });

    it("says it is not sure when no answer comes, and keeps the text", async () => {
        const { capture, store, onLate } = setUp();
        const result = capture.save({ kind: "todo", text: "Call" });
        await vi.advanceTimersByTimeAsync(1000);
        await expect(result).resolves.toEqual({ ok: false, reason: "unconfirmed" });
        expect(store.draft().text).toBe("Call");

        capture.receive({ id: "id-1", ok: true });
        expect(onLate).toHaveBeenCalledWith({ ok: true }, "todo");
        expect(store.draft().text).toBe("");
    });

    it("does not clear text typed after the one that was sent", async () => {
        const { capture, store } = setUp();
        const result = capture.save({ kind: "todo", text: "First" });
        store.saveDraft({ kind: "todo", text: "Second" });
        capture.receive({ id: "id-1", ok: true });
        await result;
        expect(store.draft().text).toBe("Second");
    });

    it("reports a lost page as unconfirmed", async () => {
        const { capture } = setUp();
        const result = capture.save({ kind: "todo", text: "Call" });
        capture.pageLost();
        await expect(result).resolves.toEqual({ ok: false, reason: "unconfirmed" });
    });

    it("saves one at a time", async () => {
        const { capture, sent } = setUp();
        void capture.save({ kind: "todo", text: "One" });
        await expect(capture.save({ kind: "todo", text: "Two" })).resolves.toEqual({
            ok: false,
            reason: "busy",
        });
        expect(sent).toHaveLength(1);
    });

    it("ignores an answer for something it did not send", async () => {
        const { capture, store } = setUp();
        void capture.save({ kind: "todo", text: "Call" });
        capture.receive({ id: "another", ok: true });
        expect(capture.saving).toBe(true);
        expect(store.draft().text).toBe("Call");
    });

    it("refuses nothing and too much, keeping what was typed", async () => {
        const { capture, store, sent } = setUp();
        await expect(capture.save({ kind: "todo", text: "   " })).resolves.toEqual({
            ok: false,
            reason: "empty",
        });
        const long = "a".repeat(MAX_CAPTURE_LENGTH + 1);
        await expect(capture.save({ kind: "note", text: long })).resolves.toEqual({
            ok: false,
            reason: "too-long",
        });
        expect(store.draft().text).toBe(long);
        expect(sent).toHaveLength(0);
    });
});

describe("arguments from a window", () => {
    it("accepts a draft of a known kind only", () => {
        expect(parseDraft({ kind: "todo", text: "a" })).toEqual({ kind: "todo", text: "a" });
        expect(parseDraft({ kind: "todo", text: "a", extra: 1 })).toEqual({
            kind: "todo",
            text: "a",
        });
        for (const value of [
            null,
            "a",
            [],
            {},
            { kind: "file", text: "a" },
            { kind: "todo", text: 1 },
            { kind: "todo", text: "a".repeat(MAX_CAPTURE_LENGTH * 10 + 1) },
        ]) {
            expect(parseDraft(value)).toBeNull();
        }
    });

    it("accepts a result with an id and a yes or no", () => {
        expect(parsePageResult({ id: "1", ok: true })).toEqual({ id: "1", ok: true });
        expect(parsePageResult({ id: "1", ok: false, reason: "limit" })).toEqual({
            id: "1",
            ok: false,
            reason: "limit",
        });
        expect(parsePageResult({ id: "1", ok: false, reason: "<img>" })).toEqual({
            id: "1",
            ok: false,
            reason: "failed",
        });
        for (const value of [null, {}, { id: 1, ok: true }, { id: "1", ok: "yes" }]) {
            expect(parsePageResult(value)).toBeNull();
        }
        expect(parsePageResult({ id: "a".repeat(65), ok: true })).toBeNull();
    });
});

describe("files on disk", () => {
    it("start empty and survive a damaged file", () => {
        const directory = folder();
        writeFileSync(join(directory, "settings.json"), "{ not json");
        writeFileSync(join(directory, "quick-capture-draft.json"), '{"kind":"x"}');
        const store = createStore(directory);
        expect(store.settings()).toEqual({
            shortcut: DEFAULT_SHORTCUT,
            media: "ask",
            notifications: true,
            sound: "genos-rise",
            chosenSound: null,
            ownSoundName: null,
            askedToMove: false,
            bounds: undefined,
        });
        expect(store.draft()).toEqual({ kind: "todo", text: "" });
    });

    it("keep notifications switched off, and on for anything else", () => {
        const directory = folder();
        createStore(directory).saveSettings({ notifications: false });
        expect(createStore(directory).settings().notifications).toBe(false);
        writeFileSync(join(directory, "settings.json"), '{"notifications":"no"}');
        expect(createStore(directory).settings().notifications).toBe(true);
    });

    it("keep the draft and the shortcut for the next start", () => {
        const directory = folder();
        createStore(directory).saveDraft({ kind: "note", text: "キープ" });
        createStore(directory).saveSettings({ shortcut: "Control+Shift+J" });
        expect(createStore(directory).draft()).toEqual({ kind: "note", text: "キープ" });
        expect(createStore(directory).settings().shortcut).toBe("Control+Shift+J");
        expect(readFileSync(join(directory, "settings.json"), "utf8")).toContain("Control");
    });
});

describe("an answer that comes too late", () => {
    const setup = () => {
        let draft: Draft = { kind: "todo", text: "" };
        const onLate = vi.fn();
        const sent: string[] = [];
        let id = 0;
        const capture = createCapture({
            store: { draft: () => draft, saveDraft: (next) => (draft = next) },
            send: (request) => (sent.push(request.id), true),
            onLate,
            timeoutMs: 1000,
            newId: () => String(++id),
        });
        return { capture, onLate, draft: () => draft };
    };

    it("names what was sent", async () => {
        vi.useFakeTimers();
        const { capture, onLate } = setup();
        const result = capture.save({ kind: "note", text: "slow" });
        await vi.advanceTimersByTimeAsync(1000);
        expect(await result).toEqual({ ok: false, reason: "unconfirmed" });
        capture.receive({ id: "1", ok: true });
        expect(onLate).toHaveBeenCalledWith({ ok: true }, "note");
        vi.useRealTimers();
    });

    it("says nothing once a newer save has started", async () => {
        vi.useFakeTimers();
        const { capture, onLate, draft } = setup();
        const first = capture.save({ kind: "todo", text: "first" });
        await vi.advanceTimersByTimeAsync(1000);
        await first;
        const second = capture.save({ kind: "todo", text: "second" });
        capture.receive({ id: "1", ok: false, reason: "failed" });
        expect(onLate).not.toHaveBeenCalled();
        expect(capture.saving).toBe(true);
        capture.receive({ id: "2", ok: true });
        expect(await second).toEqual({ ok: true });
        expect(draft().text).toBe("");
        vi.useRealTimers();
    });
});
