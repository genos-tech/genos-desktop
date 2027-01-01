/** Compiles src/ into dist/. Each preload is one file: a sandboxed preload cannot load others. */
import { cp, mkdir, rm } from "node:fs/promises";
import { build } from "esbuild";

import { buildNative } from "./build-native.mjs";

await rm("dist", { recursive: true, force: true });

const common = { bundle: true, target: "es2023", logLevel: "warning", sourcemap: false };

await build({
    ...common,
    entryPoints: ["src/main/main.ts"],
    outfile: "dist/main/main.js",
    platform: "node",
    format: "esm",
    external: ["electron"],
    // Where a build that can update itself looks. Empty for every build but a release that Apple
    // has checked, and the update test (src/main/autoUpdate.ts).
    define: {
        __GENOS_UPDATE_FEED__: JSON.stringify(process.env.GENOS_UPDATE_FEED ?? ""),
        // Only a build signed with a provisioning profile may use the https return (macReturn.ts).
        __GENOS_MAC_RETURN__: JSON.stringify(!!process.env.GENOS_PROVISIONING_PROFILE),
    },
});
await build({
    ...common,
    entryPoints: ["src/preload/site.ts", "src/preload/local.ts"],
    outdir: "dist/preload",
    outExtension: { ".js": ".cjs" },
    platform: "node",
    format: "cjs",
    external: ["electron"],
});
await build({
    ...common,
    entryPoints: ["capture", "find", "settings", "offline", "update", "screens"].map(
        (name) => `src/renderer/${name}.ts`
    ),
    outdir: "dist/renderer",
    platform: "browser",
    format: "iife",
});
await mkdir("dist/renderer", { recursive: true });
for (const file of [
    "base.css",
    "capture.css",
    "capture.html",
    "find.css",
    "find.html",
    "offline.html",
    "update.html",
    "pages.css",
    "screens.css",
    "screens.html",
    "settings.html",
]) {
    await cp(`src/renderer/${file}`, `dist/renderer/${file}`);
}
await cp("assets/logo.png", "dist/renderer/logo.png");
buildNative();
