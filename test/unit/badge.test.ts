import { describe, expect, it } from "vitest";

import { countBadge, countLabel, withDot } from "../../src/main/badge.js";

type Bitmap = ReturnType<typeof countBadge>;

const pixel = ({ width, data }: Bitmap, x: number, y: number) => [
    ...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4),
];
const WHITE = [255, 255, 255, 255];
const count = (picture: Bitmap, wanted: number[]) => {
    let found = 0;
    for (let y = 0; y < picture.height; y++) {
        for (let x = 0; x < picture.width; x++) {
            if (pixel(picture, x, y).join() === wanted.join()) found++;
        }
    }
    return found;
};

describe("the mark on the taskbar button", () => {
    it("says the number up to 9, and 9+ for more", () => {
        expect([1, 9, 10, 250].map(countLabel)).toEqual(["1", "9", "9+", "9+"]);
    });

    it("is a red disc on a clear square, with white writing", () => {
        const picture = countBadge(3);
        expect([picture.width, picture.height, picture.data.length]).toEqual([32, 32, 4096]);
        expect(pixel(picture, 0, 0)).toEqual([0, 0, 0, 0]);
        // Blue, green, red, alpha.
        expect(pixel(picture, 16, 1)).toEqual([0x35, 0x39, 0xe5, 0xff]);
        expect(count(picture, WHITE)).toBeGreaterThan(80);
    });

    it("writes each number differently", () => {
        const pictures = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) =>
            countBadge(n).data.toString("base64")
        );
        expect(new Set(pictures).size).toBe(10);
        expect(countBadge(10).data.equals(countBadge(99).data)).toBe(true);
    });
});

describe("the dot on the icon by the clock", () => {
    const blue = () => ({
        width: 32,
        height: 32,
        data: Buffer.from(Array.from({ length: 1024 }, () => [255, 0, 0, 255]).flat()),
    });

    it("sits in the lower right corner, in a clear ring, and leaves the rest", () => {
        const marked = withDot(blue());
        expect(pixel(marked, 24, 24)).toEqual([0x35, 0x39, 0xe5, 0xff]);
        expect(pixel(marked, 4, 4)).toEqual([255, 0, 0, 255]);
        // Between the dot and the picture: nothing.
        expect(pixel(marked, 15, 24)).toEqual([0, 0, 0, 0]);
    });

    it("leaves the picture it was made from as it was", () => {
        const picture = blue();
        withDot(picture);
        expect(picture.data.equals(blue().data)).toBe(true);
    });
});
