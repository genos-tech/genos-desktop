import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// @ts-expect-error a plain script, run by the workflow with Node alone
import * as release from "../../scripts/release/release.mjs";
import { macSigning } from "../../signing.config.js";

describe("a release's files", () => {
    it("keeps the disk image's name, which the download page links, and versions the rest", () => {
        expect(release.assetNames("arm64", "1.2.3")).toEqual({
            dmg: "Genos-mac-arm64.dmg",
            zip: "Genos-mac-arm64-1.2.3.zip",
            feed: "updates-mac-arm64.json",
        });
    });

    it("names the newest version and where its zip is", () => {
        const feed = release.updateFeed({
            version: "1.2.3",
            url: release.releaseZipUrl("x64", "1.2.3"),
            date: "2027-01-01T00:00:00.000Z",
        });
        expect(feed.currentRelease).toBe("1.2.3");
        expect(feed.releases[0].updateTo.url).toBe(
            "https://github.com/genos-tech/genos-desktop/releases/download/v1.2.3/Genos-mac-x64-1.2.3.zip"
        );
    });

    it.each(["1.2", "1.2.3-beta", "v1.2.3", ""])("refuses the version %j", (version) => {
        expect(() => release.checkVersion(version)).toThrow();
    });

    it("releases only an Electron that still gets fixes", () => {
        const published = ["42.0.0", "43.1.0", "44.0.1", "45.8.2", "46.0.0-beta.1"];
        expect(release.electronIsSupported("43.9.0", published)).toBe(true);
        expect(release.electronIsSupported("42.9.0", published)).toBe(false);
    });
});

describe("signing", () => {
    it("is left ad hoc without a certificate", () => {
        expect(macSigning({ APPLE_API_KEY_FILE: "k" })).toBeNull();
    });

    const signed = {
        GENOS_SIGN_IDENTITY: "ABC",
        GENOS_KEYCHAIN: "/tmp/k",
        APPLE_API_KEY_FILE: "/tmp/key.p8",
        APPLE_API_KEY_ID: "KEY",
        APPLE_API_ISSUER_ID: "ISSUER",
    };

    it("never turns a failed signature into a warning", () => {
        const signing = macSigning(signed)!;
        expect(signing.osxSign.continueOnError).toBe(false);
        expect(signing.osxSign.preEmbedProvisioningProfile).toBe(false);
        expect(signing.osxNotarize).toEqual({
            appleApiKey: "/tmp/key.p8",
            appleApiKeyId: "KEY",
            appleApiIssuer: "ISSUER",
        });
        expect(signing.extendInfo).toEqual({ ElectronSquirrelPreventDowngrades: true });
    });

    it("gives huddles their rights to the app and its plain helper only", () => {
        const { optionsForFile } = macSigning(signed)!.osxSign;
        const app = "/x/Genos.app";
        for (const path of [app, `${app}/Contents/Frameworks/Genos Helper.app`]) {
            expect(optionsForFile(path)).toEqual({
                entitlements: "build/mac/app.entitlements.plist",
            });
        }
        expect(optionsForFile(`${app}/Contents/Frameworks/Genos Helper (GPU).app`)).toEqual({});
    });

    it("gives the site's links to the app alone, and only with a profile", () => {
        const signing = macSigning({ ...signed, GENOS_PROVISIONING_PROFILE: "/tmp/p" })!;
        const { optionsForFile } = signing.osxSign;
        expect(optionsForFile("/x/Genos.app")).toEqual({
            entitlements: "build/mac/links.entitlements.plist",
        });
        expect(optionsForFile("/x/Genos.app/Contents/Frameworks/Genos Helper.app")).toEqual({
            entitlements: "build/mac/app.entitlements.plist",
        });
        expect(signing.extendInfo).toEqual({
            ElectronSquirrelPreventDowngrades: true,
            NSUserActivityTypes: ["NSUserActivityTypeBrowsingWeb"],
        });
    });

    it("asks for both of the site's domains in the build that carries a profile", () => {
        // applinks: the site's links open the app. webcredentials: a sign-in can come back to it
        // over https (MIP-4061). Neither is granted without the profile.
        const links = readFileSync("build/mac/links.entitlements.plist", "utf8");
        for (const domain of ["applinks:genosai.dev", "webcredentials:genosai.dev"]) {
            expect(links).toContain(`<string>${domain}</string>`);
        }
        expect(readFileSync("build/mac/app.entitlements.plist", "utf8")).not.toContain(
            "associated-domains"
        );
    });

    it("never sends the update test's own certificate to Apple", () => {
        expect(macSigning({ ...signed, GENOS_SIGN_TEST: "1" })!.osxNotarize).toBeUndefined();
    });

    it("turns library validation off only for that test", () => {
        const off = (name: string) =>
            readFileSync(`build/mac/${name}.entitlements.plist`, "utf8").includes(
                "disable-library-validation"
            );
        expect([off("app"), off("links"), off("test")]).toEqual([false, false, true]);
    });
});
