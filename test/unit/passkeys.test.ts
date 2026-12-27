import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { canUsePasskeys } from "../../src/main/passkeys.js";

const RELEASED = {
    platform: "darwin",
    isPackaged: true,
    hasProfile: true,
    systemVersion: "15.7.1",
};

describe("passkeys", () => {
    it("are used in a Mac build signed for the site", () => {
        expect(canUsePasskeys(RELEASED)).toBe(true);
        expect(canUsePasskeys({ ...RELEASED, systemVersion: "13.0" })).toBe(true);
    });

    it.each([
        ["Windows", { platform: "win32", systemVersion: "10.0.26100" }],
        ["Linux", { platform: "linux", systemVersion: "24.04" }],
        ["development", { isPackaged: false }],
        ["a build without a profile", { hasProfile: false }],
        ["macOS 12", { systemVersion: "12.7.6" }],
        ["an unreadable version", { systemVersion: "" }],
    ])("are not used on %s", (_name, change) => {
        expect(canUsePasskeys({ ...RELEASED, ...change })).toBe(false);
    });

    it("belong to genosai.dev and no other site", () => {
        const file = readFileSync("build/mac/links.entitlements.plist", "utf8");
        expect(file.match(/webcredentials:[^<]*/g)).toEqual(["webcredentials:genosai.dev"]);
    });
});
