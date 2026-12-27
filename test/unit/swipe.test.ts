import { describe, expect, it, vi } from "vitest";

import { onSwipe } from "../../src/main/swipe.js";

const swipe = (direction: string) => {
    const actions = { back: vi.fn(), forward: vi.fn() };
    onSwipe(direction, actions);
    return [actions.back.mock.calls.length, actions.forward.mock.calls.length];
};

describe("the trackpad swipe", () => {
    it("goes back on left and forward on right, as the Mac's browsers do", () => {
        expect(swipe("left")).toEqual([1, 0]);
        expect(swipe("right")).toEqual([0, 1]);
    });

    it("does nothing on up and down", () => {
        expect(swipe("up")).toEqual([0, 0]);
        expect(swipe("down")).toEqual([0, 0]);
    });
});
