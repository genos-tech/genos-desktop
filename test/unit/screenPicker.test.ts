import { describe, expect, it } from "vitest";

import { createScreenPicker } from "../../src/main/screenPicker.js";

const screens = ["one", "two"].map((name) => ({
    thumbnail: { toDataURL: () => `data:image/png;base64,${name}` },
}));

const picking = () => {
    const windows: { closed: boolean; destroy(): void }[] = [];
    const picker = createScreenPicker((count, closed) => {
        const window = {
            count,
            closed: false,
            destroy() {
                if (this.closed) return;
                this.closed = true;
                closed();
            },
        };
        windows.push(window);
        return window;
    });
    return { picker, windows };
};

describe("screen pictures", () => {
    it("hands its window the pictures, and answers with the one clicked", async () => {
        const { picker, windows } = picking();
        const answer = picker.pick(screens);
        expect(picker.pictures()).toEqual([
            "data:image/png;base64,one",
            "data:image/png;base64,two",
        ]);
        picker.answer(1);
        expect(await answer).toBe(1);
        expect(windows.map((window) => window.closed)).toEqual([true]);
        expect(picker.pictures()).toEqual([]);
    });

    it("answers nothing when the window is closed", async () => {
        const { picker, windows } = picking();
        const answer = picker.pick(screens);
        windows[0]!.destroy();
        expect(await answer).toBeNull();
    });

    it.each([null, -1, 2, 0.5, "1", undefined])("answers nothing for %j", async (value) => {
        const { picker } = picking();
        const answer = picker.pick(screens);
        picker.answer(value);
        expect(await answer).toBeNull();
    });

    it("has no window to answer before it asks", () => {
        const { picker } = picking();
        picker.answer(0);
        expect(picker.window()).toBeNull();
    });
});
