/**
 * Starts the packaged app once and proves that its window opens. No host name resolves, so
 * nothing is sent to Genos or anywhere else: the window shows the "cannot be reached" page.
 * Also proves that the packaged app refuses to start with an unsafe switch.
 *
 * Usage: node scripts/smoke.mjs <path to the Genos program> [folder for a screenshot]
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const [binary, shots] = process.argv.slice(2);
if (!binary) throw new Error("Which program?");

const OFFLINE = "--host-resolver-rules=MAP * ~NOTFOUND";
const extra = (process.env.SMOKE_SWITCHES ?? "").split(" ").filter(Boolean);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const run = (switches) => {
    const child = spawn(binary, [...extra, ...switches], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (data) => (output += data));
    child.stderr.on("data", (data) => (output += data));
    let code = null;
    child.on("exit", (value, signal) => (code = value ?? signal));
    return { child, output: () => output, code: () => code };
};

const fail = (what, app) => {
    console.error(app.output());
    app.child.kill("SIGKILL");
    throw new Error(what);
};

const app = run([OFFLINE]);
const wanted = ["genos-desktop: window-shown", "genos-desktop: page-offline"];
for (let waited = 0; !wanted.every((line) => app.output().includes(line)); waited += 500) {
    if (app.code() !== null) fail(`The app stopped with ${app.code()}`, app);
    if (waited > 60_000) fail("The window did not open within 60 seconds", app);
    await sleep(500);
}
console.log("The window opened.");

// A Genos sign-in link from outside reaches the running app. Told, not required: it depends on
// what the system has registered on this Mac.
if (process.platform === "darwin") {
    const services = "/System/Library/Frameworks/CoreServices.framework/Frameworks";
    try {
        const bundle = join(binary, "..", "..", "..");
        const register = `${services}/LaunchServices.framework/Support/lsregister`;
        execFileSync(register, ["-f", bundle]);
        execFileSync("open", ["dev.genosai.desktop:/oauth?state=smoke"]);
        for (let waited = 0; !app.output().includes("app-address") && waited < 10_000;) {
            await sleep(500);
            waited += 500;
        }
    } catch (error) {
        console.log(`Opening the link failed: ${error.message}`);
    }
    const reached = app.output().includes("genos-desktop: app-address");
    console.log(reached ? "A Genos link reached the app." : "NOT SEEN: a Genos link in the app.");
}

// The list of windows and a picture of the screen, as seen from outside the app.
if (process.platform === "darwin" && shots) {
    mkdirSync(shots, { recursive: true });
    await sleep(3000);
    execFileSync("swift", [join("scripts", "windows.swift"), "Genos"], { stdio: "inherit" });
    execFileSync("screencapture", ["-x", join(shots, "mac-first-start.png")]);
}
app.child.kill("SIGTERM");
for (let waited = 0; app.code() === null; waited += 200) {
    if (waited > 10_000) app.child.kill("SIGKILL");
    await sleep(200);
}

for (const unsafe of ["--remote-debugging-port=0", "--ignore-certificate-errors"]) {
    const refused = run([OFFLINE, unsafe]);
    for (let waited = 0; refused.code() === null; waited += 200) {
        if (waited > 20_000) fail(`The app ran with ${unsafe}`, refused);
        await sleep(200);
    }
    if (refused.output().includes("window-shown")) fail("It opened a window first", refused);
    console.log(`With ${unsafe} it stopped (${refused.code()}).`);
}
