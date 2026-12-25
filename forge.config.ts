/** Electron Forge: how the app is packaged. */
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { MakerZIP } from "@electron-forge/maker-zip";
import { FusesPlugin } from "@electron-forge/plugin-fuses";
import type { ForgeConfig } from "@electron-forge/shared-types";

import { FUSES } from "./fuses.config.js";
import { BUILT_IN_SOUNDS } from "./src/shared/sound.js";

/** Only the built code and the icons go into the app. It has no packages of its own to ship. */
const SHIPPED = /^\/(package\.json$|dist(\/|$)|assets(\/|$))/;

const config: ForgeConfig = {
    packagerConfig: {
        name: "Genos",
        executableName: "Genos",
        appBundleId: "dev.genosai.desktop",
        appCategoryType: "public.app-category.productivity",
        icon: "assets/icon",
        // macOS looks for a notification's sound in the app's Resources folder.
        extraResource: BUILT_IN_SOUNDS.map(({ file }) => `assets/sounds/${file}`),
        // The address the browser comes back to after a sign-in.
        protocols: [{ name: "Genos", schemes: ["dev.genosai.desktop"] }],
        // macOS marks each file the app writes as "from the internet", as a browser's downloads are,
        // and asks before it opens a program among them. Chromium leaves this to the app.
        extendInfo: { LSFileQuarantineEnabled: true },
        asar: true,
        ignore: (path: string) => path !== "" && !SHIPPED.test(path),
    },
    makers: [new MakerZIP({}, ["darwin"])],
    plugins: [new FusesPlugin(FUSES)],
    hooks: {
        // Apple Silicon starts nothing without a signature. There is no paid Apple account yet,
        // so the app is signed "ad hoc" (no identity), after everything inside it is final.
        postPackage: async (_config, result) => {
            if (result.platform !== "darwin") return;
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
