import { describe, expect, it, vi } from "vitest";

import { retryFailedLoads } from "../../src/main/retryLoad.js";

const page = () => {
    let fail: (event: unknown, code: number, text: string, url: string, main: boolean) => void;
    const load = vi.fn();
    retryFailedLoads({ on: (_event, listener) => (fail = listener) }, load, 3, (run) => run());
    return { load, fail: (code: number, main = true) => fail(null, code, "", "", main) };
};

describe("the app's own pages", () => {
    it("are loaded again after a failed load, three times at most", () => {
        const { load, fail } = page();
        for (let i = 0; i < 5; i++) fail(-9);
        expect(load).toHaveBeenCalledTimes(3);
    });

    it("are left alone when a load was only cancelled, or a frame failed", () => {
        const { load, fail } = page();
        fail(-3);
        fail(-9, false);
        expect(load).not.toHaveBeenCalled();
    });
});
