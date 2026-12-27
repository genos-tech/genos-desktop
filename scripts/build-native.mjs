/**
 * The Mac app's one piece of native code (src/native/authSession.mm), compiled for both processors.
 * It uses Node-API, which keeps working from one Electron to the next, so the headers are those of
 * the Node that builds. Needs Apple's command line tools.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

export const buildNative = () => {
    if (process.platform !== "darwin") return;
    mkdirSync("dist/native", { recursive: true });
    execFileSync(
        "xcrun",
        [
            "clang++",
            "-bundle",
            // The functions of Node-API come from the program that loads this.
            "-undefined",
            "dynamic_lookup",
            "-std=c++17",
            "-fobjc-arc",
            "-O2",
            "-Wall",
            ...["-arch", "arm64", "-arch", "x86_64"],
            "-mmacosx-version-min=12.0",
            "-DNAPI_VERSION=8",
            "-I",
            join(dirname(process.execPath), "..", "include", "node"),
            ...["-framework", "AppKit", "-framework", "AuthenticationServices"],
            ...["-o", "dist/native/auth-session.node"],
            "src/native/authSession.mm",
        ],
        { stdio: "inherit" }
    );
};
