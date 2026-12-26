/**
 * The pictures of the unread mark on Windows and Linux, drawn by the app, so that there is no set
 * of image files to keep in step. Pixels are BGRA with premultiplied alpha, as Electron's bitmaps
 * are.
 */
export type Bitmap = { width: number; height: number; data: Buffer };

const RED = [0x35, 0x39, 0xe5, 0xff] as const;
const WHITE = [0xff, 0xff, 0xff, 0xff] as const;

/** Five dots wide and seven high; the plus is as tall as the digits' middle. */
const GLYPHS: Record<string, readonly string[]> = {
    "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
    "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
    "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
    "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
    "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
    "6": [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
    "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
    "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
    "9": [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
    "+": ["...", "...", ".#.", "###", ".#.", "...", "..."],
};

/** What the mark says: the number, or "9+" for anything more. */
export const countLabel = (count: number): string => (count > 9 ? "9+" : String(count));

/** How much of the pixel at x, y a disc covers, from 0 to 1. */
const covered = (x: number, y: number, cx: number, cy: number, radius: number): number => {
    let inside = 0;
    for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
            if (Math.hypot(x + (i + 0.5) / 4 - cx, y + (j + 0.5) / 4 - cy) <= radius) inside++;
        }
    }
    return inside / 16;
};

/** Paints a disc over the picture; with no colour, it cuts the disc out of it. */
const disc = (
    { width, height, data }: Bitmap,
    cx: number,
    cy: number,
    radius: number,
    colour: readonly number[] | null
) => {
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const share = covered(x, y, cx, cy, radius);
            if (!share) continue;
            for (let channel = 0; channel < 4; channel++) {
                const at = (y * width + x) * 4 + channel;
                const paint = colour ? colour[channel]! * share : 0;
                data[at] = Math.round(paint + data[at]! * (1 - share));
            }
        }
    }
};

/** A red disc with the number in it, 32 by 32: the mark on the taskbar button on Windows. */
export const countBadge = (count: number): Bitmap => {
    const size = 32;
    const picture = { width: size, height: size, data: Buffer.alloc(size * size * 4) };
    disc(picture, size / 2, size / 2, size / 2, RED);

    const glyphs = [...countLabel(count)].map((letter) => GLYPHS[letter]!);
    // One dot of a glyph is this many pixels. "9+" is drawn narrower than a lone digit, but as
    // tall: the button shows the mark at half this size.
    const wide = glyphs.length > 1 ? 2 : 3;
    const high = 3;
    const columns = glyphs.reduce((sum, glyph) => sum + glyph[0]!.length, glyphs.length - 1);
    let left = Math.floor((size - columns * wide) / 2);
    const top = Math.floor((size - 7 * high) / 2);
    for (const glyph of glyphs) {
        for (let row = 0; row < glyph.length * high; row++) {
            for (let column = 0; column < glyph[0]!.length * wide; column++) {
                if (glyph[Math.floor(row / high)]![Math.floor(column / wide)] !== "#") continue;
                picture.data.set(WHITE, ((top + row) * size + left + column) * 4);
            }
        }
        left += (glyph[0]!.length + 1) * wide;
    }
    return picture;
};

/**
 * A copy of the picture with a red dot in its lower right corner, and a clear ring around the dot
 * so that it is seen on a picture of any colour.
 */
export const withDot = ({ width, height, data }: Bitmap): Bitmap => {
    const picture = { width, height, data: Buffer.from(data) };
    const size = Math.min(width, height);
    const radius = size * 0.24;
    const cx = width - radius;
    const cy = height - radius;
    disc(picture, cx, cy, radius + size * 0.08, null);
    disc(picture, cx, cy, radius, RED);
    return picture;
};
