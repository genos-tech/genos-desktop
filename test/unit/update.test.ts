import { describe, expect, it, vi } from "vitest";

import { createUpdateCheck, isBelow, parseMinimum } from "../../src/main/update.js";

describe("the lowest supported version", () => {
    it.each([
        ["0.1.0", "0.2.0", true],
        ["0.9.0", "0.10.0", true],
        ["1.0.0", "1.0.1", true],
        ["0.2.0", "0.2.0", false],
        ["1.0.0", "0.9.9", false],
        ["0.10.0", "0.9.0", false],
    ])("%s below %s: %s", (version, minimum, below) => {
        expect(isBelow(version, minimum)).toBe(below);
    });

    it("is read from the desktop entry only", () => {
        const answer = { desktop: { minimum: "0.2.0" }, iphone: { minimum: "9.0.0" } };
        expect(parseMinimum(answer)).toBe("0.2.0");
    });

    it.each([
        ["no answer", null],
        ["another shape", "<html>"],
        ["no desktop entry", { iphone: { minimum: "9.0.0" } }],
        ["an empty value", { desktop: { minimum: "" } }],
        ["not a version", { desktop: { minimum: "9" } }],
        ["more than a version", { desktop: { minimum: "9.0.0-x" } }],
        ["a number", { desktop: { minimum: 9 } }],
    ])("is no limit for %s", (_what, answer) => {
        expect(parseMinimum(answer)).toBeNull();
    });
});

describe("asking the server", () => {
    const check = (answers: (unknown | Error)[]) => {
        const changed = vi.fn();
        const update = createUpdateCheck({
            version: "0.1.0",
            ask: async () => {
                const next = answers.shift();
                if (next instanceof Error) throw next;
                return next;
            },
            changed,
        });
        return { update, changed };
    };
    const needs = { desktop: { minimum: "0.2.0" } };

    it("tells once when this version is too old", async () => {
        const { update, changed } = check([needs, needs]);
        await update.check();
        await update.check();
        expect(update.outdated).toBe(true);
        expect(changed.mock.calls).toEqual([[true]]);
    });

    it("tells when the limit is lowered again", async () => {
        const { update, changed } = check([needs, { desktop: { minimum: "0.1.0" } }]);
        await update.check();
        await update.check();
        expect(update.outdated).toBe(false);
        expect(changed.mock.calls).toEqual([[true], [false]]);
    });

    it("says whether it got an answer", async () => {
        const { update } = check([new Error("offline"), "<html>", needs, needs]);
        await expect(update.check()).resolves.toBe(false);
        await expect(update.check()).resolves.toBe(false);
        await expect(update.check()).resolves.toBe(true);
        await expect(update.check()).resolves.toBe(true);
    });

    it("locks nobody out, and lets nobody in, when the server cannot be asked", async () => {
        const offline = new Error("offline");
        const { update, changed } = check([offline, needs, offline, "<html>"]);
        await update.check();
        expect(update.outdated).toBe(false);
        await update.check();
        await update.check();
        expect(update.outdated).toBe(true);
        // An answer that is not the list is no news either.
        await update.check();
        expect(update.outdated).toBe(true);
        expect(changed).toHaveBeenCalledOnce();
    });
});
