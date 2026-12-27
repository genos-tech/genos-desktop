/** Electron Forge: how the app is packaged. */
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { MakerDeb } from "@electron-forge/maker-deb";
import { MakerSquirrel } from "@electron-forge/maker-squirrel";
import { MakerZIP } from "@electron-forge/maker-zip";
import { FusesPlugin } from "@electron-forge/plugin-fuses";
import type { ForgeConfig } from "@electron-forge/shared-types";

import { FUSES } from "./fuses.config.js";
import { macSigning } from "./signing.config.js";
import { BUILT_IN_SOUNDS } from "./src/shared/sound.js";

/** Only the built code and the icons go into the app. It has no packages of its own to ship. */
const SHIPPED = /^\/(package\.json$|dist(\/|$)|assets(\/|$))/;

/** Null unless the release workflow, or the update test, brought a certificate. */
const signing = macSigning(process.env);

const config: ForgeConfig = {
    packagerConfig: {
        name: "Genos",
        executableName: "Genos",
        appBundleId: "dev.genosai.desktop",
        appCategoryType: "public.app-category.productivity",
        // The Mac takes icon.icns, Windows icon.ico.
        icon: "assets/icon",
        // macOS looks for a notification's sound in the app's Resources folder.
        extraResource: BUILT_IN_SOUNDS.map(({ file }) => `assets/sounds/${file}`),
        // The address the browser comes back to after a sign-in.
        protocols: [{ name: "Genos", schemes: ["dev.genosai.desktop"] }],
        // macOS marks each file the app writes as "from the internet", as a browser's downloads are,
        // and asks before it opens a program among them. Chromium leaves this to the app.
        extendInfo: {
            LSFileQuarantineEnabled: true,
            // Shown by macOS when a huddle first asks. A build signed with the hardened runtime
            // also needs the entitlements in build/mac.
            NSMicrophoneUsageDescription:
                "Genos uses the microphone so that the others in a huddle can hear you.",
            NSCameraUsageDescription:
                "Genos uses the camera so that the others in a huddle can see you, when you turn it on.",
            ...signing?.extendInfo,
        },
        ...(signing ? { osxSign: signing.osxSign } : {}),
        ...(signing?.osxNotarize ? { osxNotarize: signing.osxNotarize } : {}),
        // Native code cannot be loaded from inside the archive (src/native, Mac only).
        asar: { unpack: "*.node" },
        ignore: (path: string) => path !== "" && !SHIPPED.test(path),
    },
    makers: [
        new MakerZIP({}, ["darwin", "win32"]),
        // The Windows installer: it needs no administrator, and makes the Start menu shortcut
        // that Windows wants before it shows a notification.
        new MakerSquirrel({
            name: "Genos",
            setupExe: "Genos-Setup.exe",
            setupIcon: "assets/icon.ico",
            // The icon of the entry in Windows' list of installed apps, fetched at install time.
            // Without it that entry shows Electron's own logo.
            iconUrl:
                "https://raw.githubusercontent.com/genos-tech/genos-desktop/main/assets/icon.ico",
            authors: "Genos",
            noMsi: true,
        }),
        new MakerDeb({
            options: {
                // Named after the app's id: Linux asks for that name before it gives an app a
                // system-wide shortcut (package.json, desktopName).
                name: "dev.genosai.desktop",
                productName: "Genos",
                genericName: "Genos",
                bin: "Genos",
                maintainer: "Genos",
                homepage: "https://genosai.dev",
                icon: "assets/logo.png",
                section: "web",
                categories: ["Office"],
                mimeType: ["x-scheme-handler/dev.genosai.desktop"],
            },
        }),
    ],
    plugins: [new FusesPlugin(FUSES)],
    hooks: {
        // Apple Silicon starts nothing without a signature. Without a certificate the app is
        // signed "ad hoc" (no identity), after everything inside it is final.
        postPackage: async (_config, result) => {
            if (result.platform !== "darwin" || signing) return;
            for (const folder of result.outputPaths) {
                for (const name of readdirSync(folder).filter((entry) => entry.endsWith(".app"))) {
                    const bundle = join(folder, name);
                    execFileSync("codesign", ["--force", "--deep", "--sign", "-", bundle], {
                        stdio: "inherit",
                    });
                    execFileSync("codesign", ["--verify", "--deep", "--strict", bundle], {
                        stdio: "inherit",
                    });
                }
            }
        },
    },
};

export default config;
