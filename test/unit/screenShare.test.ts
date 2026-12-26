import { describe, expect, it } from "vitest";

import { createScreenShare, screenQuestion } from "../../src/main/screenShare.js";

const origin = "https://genosai.dev";
const top = { name: "top" };
const screens = [
    { id: "screen:1:0", name: "Screen 1" },
    { id: "screen:2:0", name: "Screen 2" },
];

const sharing = (choice = 0, found = screens, systemPicker = false) => {
    const asked: string[][] = [];
    const share = createScreenShare({
        origin,
        systemPicker,
        siteFrame: () => top,
        screens: async () => found,
        choose: async (question) => {
            asked.push(question.buttons);
            return choice;
        },
    });
    const give = (
        request: Partial<{
            frame: object | null;
            securityOrigin: string;
            videoRequested: boolean;
        }> = {}
    ) => {
        let streams: unknown;
        share.give(
            { frame: top, securityOrigin: `${origin}/`, videoRequested: true, ...request },
            (given) => (streams = given)
        );
        return streams;
    };
    return { share, asked, give };
};

describe("screen share", () => {
    it("asks first, then gives the screen the person chose, once and without sound", async () => {
        const { share, give } = sharing(1);
        expect(await share.permit()).toBe(true);
        expect(give()).toEqual({ video: screens[1] });
        expect(give()).toBeNull();
    });

    it("gives nothing to a page that was not asked about", () => {
        expect(sharing().give()).toBeNull();
    });

    it("refuses a capture that wants the computer's sound, without asking", async () => {
        const { share, asked } = sharing();
        expect(await share.permit(["audio", "video"])).toBe(false);
        expect(asked).toEqual([]);
    });

    it("refuses on Cancel", async () => {
        const { share, give } = sharing(2);
        expect(await share.permit()).toBe(false);
        expect(give()).toBeNull();
    });

    it("forgets an earlier yes on the next Cancel", async () => {
        let choice = 0;
        const share = createScreenShare({
            origin,
            systemPicker: false,
            siteFrame: () => top,
            screens: async () => screens,
            choose: async () => choice,
        });
        await share.permit();
        choice = 2;
        expect(await share.permit()).toBe(false);
        let streams: unknown;
        share.give(
            { frame: top, securityOrigin: origin, videoRequested: true },
            (given) => (streams = given)
        );
        expect(streams).toBeNull();
    });

    it.each([
        ["a frame inside the page", { frame: { name: "inner" } }],
        ["a frame that is gone", { frame: null }],
        ["another site", { securityOrigin: "https://example.com/" }],
        ["a request without a picture", { videoRequested: false }],
    ])("gives nothing to %s", async (_name, request) => {
        const { share, give } = sharing();
        await share.permit();
        expect(give(request)).toBeNull();
    });

    it("refuses when the computer offers no screen", async () => {
        const { share, asked } = sharing(0, []);
        expect(await share.permit()).toBe(false);
        expect(asked).toEqual([]);
    });

    it("asks before the system's own picker too", async () => {
        const yes = sharing(0, screens, true);
        expect(await yes.share.permit()).toBe(true);
        expect(yes.asked).toEqual([["Choose what to share", "Cancel"]]);
        expect(await sharing(1, screens, true).share.permit()).toBe(false);
    });

    it("shares nothing on Enter or Escape", () => {
        for (const [count, picker] of [
            [1, false],
            [3, false],
            [1, true],
        ] as const) {
            const question = screenQuestion(count, picker);
            expect(question.buttons[question.defaultId]).toBe("Cancel");
            expect(question.cancelId).toBe(question.defaultId);
            expect(question.buttons).toHaveLength(count + 1);
        }
    });

    it("asks once at a time", async () => {
        let answer: (choice: number) => void = () => {};
        const share = createScreenShare({
            origin,
            systemPicker: false,
            siteFrame: () => top,
            screens: async () => screens,
            choose: () => new Promise<number>((done) => (answer = done)),
        });
        const first = share.permit();
        expect(await share.permit()).toBe(false);
        await new Promise((done) => setImmediate(done));
        answer(0);
        expect(await first).toBe(true);
    });

    it.each([
        ["the screen whose picture was clicked", 1, { video: screens[1] }],
        ["nothing on Cancel", null, null],
        ["nothing for a number that is no screen", 7, null],
    ])("with two screens, gives %s", async (_name, choice, expected) => {
        const shown: unknown[] = [];
        const share = createScreenShare({
            origin,
            systemPicker: false,
            siteFrame: () => top,
            screens: async () => screens,
            choose: async () => expect.fail("asked with buttons"),
            pickScreen: async (found) => {
                shown.push(found);
                return choice;
            },
        });
        expect(await share.permit()).toBe(expected !== null);
        expect(shown).toEqual([screens]);
        let streams: unknown;
        share.give(
            { frame: top, securityOrigin: origin, videoRequested: true },
            (given) => (streams = given)
        );
        expect(streams).toEqual(expected);
    });

    it("asks with buttons when there is one screen", async () => {
        const share = createScreenShare({
            origin,
            systemPicker: false,
            siteFrame: () => top,
            screens: async () => screens.slice(0, 1),
            choose: async () => 0,
            pickScreen: async () => expect.fail("showed pictures"),
        });
        expect(await share.permit()).toBe(true);
    });
});
