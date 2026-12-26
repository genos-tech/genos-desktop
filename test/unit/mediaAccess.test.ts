import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { createMediaAccess, mediaQuestion } from "../../src/main/mediaAccess.js";
import { createStore } from "../../src/main/store.js";
import type { MediaAnswer } from "../../src/shared/protocol.js";

const ALLOW = 0;
const REFUSE = 1;

const access = (
    start: MediaAnswer = "ask",
    choose: () => Promise<number | null> = async () => 0
) => {
    const state = { kept: start, asked: 0 };
    const media = createMediaAccess({
        answer: () => state.kept,
        keep: (answer) => (state.kept = answer),
        choose: async () => {
            state.asked += 1;
            return choose();
        },
    });
    return { media, state };
};

describe("the question before the microphone and camera", () => {
    it("asks in plain words, and Enter and Escape allow nothing", () => {
        const question = mediaQuestion();
        expect(question.message).toBe("Let Genos use your microphone and camera?");
        expect(question.buttons).toEqual(["Allow", "Don't allow"]);
        expect(question.defaultId).toBe(REFUSE);
        expect(question.cancelId).toBe(REFUSE);
    });

    it("asks once, and keeps a yes", async () => {
        const { media, state } = access("ask", async () => ALLOW);
        expect(media.allowed()).toBe(false);
        expect(await media.permit()).toBe(true);
        expect(await media.permit()).toBe(true);
        expect(media.allowed()).toBe(true);
        expect(state).toEqual({ kept: "allow", asked: 1 });
    });

    it("asks once, and keeps a no", async () => {
        const { media, state } = access("ask", async () => REFUSE);
        expect(await media.permit()).toBe(false);
        expect(await media.permit()).toBe(false);
        expect(media.allowed()).toBe(false);
        expect(state).toEqual({ kept: "block", asked: 1 });
    });

    it("puts one question for requests that come together", async () => {
        let reply: (button: number) => void = () => {};
        const { media, state } = access("ask", () => new Promise((done) => (reply = done)));
        const both = [media.permit(), media.permit()];
        await new Promise((done) => setImmediate(done));
        reply(ALLOW);
        expect(await Promise.all(both)).toEqual([true, true]);
        expect(state.asked).toBe(1);
    });

    it("keeps nothing when the question could not be put", async () => {
        for (const choose of [
            async () => null,
            async () => {
                throw new Error("no window");
            },
        ]) {
            const { media, state } = access("ask", choose);
            expect(await media.permit()).toBe(false);
            expect(state.kept).toBe("ask");
            expect(await media.permit()).toBe(false);
            expect(state.asked).toBe(2);
        }
    });

    it("holds to a no chosen in Settings while the question was open", async () => {
        let reply: (button: number) => void = () => {};
        const { media, state } = access("ask", () => new Promise((done) => (reply = done)));
        const waiting = media.permit();
        await new Promise((done) => setImmediate(done));
        state.kept = "block";
        reply(ALLOW);
        expect(await waiting).toBe(false);
        expect(state.kept).toBe("block");
    });
});

describe("the kept answer", () => {
    const directory = () => mkdtempSync(join(tmpdir(), "genos-media-"));

    it("is to ask until the person has answered, and then stays", () => {
        const dir = directory();
        expect(createStore(dir).settings().media).toBe("ask");
        createStore(dir).saveSettings({ media: "block" });
        expect(createStore(dir).settings().media).toBe("block");
    });

    it("is to ask when the file says anything else", () => {
        const dir = directory();
        for (const media of ["yes", true, 1, null]) {
            writeFileSync(join(dir, "settings.json"), JSON.stringify({ media }));
            expect(createStore(dir).settings().media).toBe("ask");
        }
    });
});
