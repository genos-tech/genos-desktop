/**
 * The app updates itself from one version to the next, on a real Mac. Two builds are made and
 * signed with the same certificate (GENOS_SIGN_IDENTITY: a release's own, or the one of
 * test-identity.sh). The older one is put into /Applications, finds the newer one in a feed served
 * on this computer, downloads it, and is quit; then the app in /Applications must be the newer one.
 * No site is reached: names do not resolve.
 *
 * Usage: node scripts/release/update-test.mjs
 */
import { execFileSync, spawn } from "node:child_process";
import { createReadStream, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";

import { updateFeed } from "./release.mjs";

if (process.platform !== "darwin") throw new Error("On a Mac only");
if (!process.env.GENOS_SIGN_IDENTITY) throw new Error("Which certificate? (GENOS_SIGN_IDENTITY)");

const { arch } = process;
const installed = "/Applications/Genos.app";
if (existsSync(installed)) throw new Error(`${installed} exists: not replacing it`);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const served = mkdtempSync(join(tmpdir(), "genos-feed-"));

const server = createServer((request, response) => {
    const file = join(served, basename(request.url.split("?")[0]));
    console.log(`feed: ${request.url}`);
    if (!existsSync(file)) return void response.writeHead(404).end();
    response.writeHead(200, {
        "content-type": file.endsWith(".json") ? "application/json" : "application/zip",
    });
    createReadStream(file).pipe(response);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const feed = `http://127.0.0.1:${server.address().port}`;

const manifest = readFileSync("package.json", "utf8");
const current = JSON.parse(manifest).version;
const next = current.replace(/\d+$/, (patch) => String(Number(patch) + 1));

/** Packages the app as `version`, looking for updates in the feed above. */
const build = (version) => {
    writeFileSync("package.json", JSON.stringify({ ...JSON.parse(manifest), version }, null, 4));
    const env = { ...process.env, GENOS_UPDATE_FEED: feed };
    delete env.APPLE_API_KEY_FILE;
    execFileSync("npm", ["run", "build"], { env, stdio: "inherit" });
    execFileSync("npx", ["electron-forge", "package", `--arch=${arch}`], { env, stdio: "inherit" });
    return join("out", `Genos-darwin-${arch}`, "Genos.app");
};

const versionOf = (app) => {
    try {
        return execFileSync(
            "plutil",
            ["-extract", "CFBundleShortVersionString", "raw", join(app, "Contents", "Info.plist")],
            { encoding: "utf8" }
        ).trim();
    } catch {
        // Being replaced at this moment.
        return "";
    }
};

const run = () => {
    const child = spawn(join(installed, "Contents", "MacOS", "Genos"), [
        "--host-resolver-rules=MAP * ~NOTFOUND",
    ]);
    let output = "";
    const keep = (data) => {
        output += data;
        process.stdout.write(data);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const exited = new Promise((resolve) => child.on("exit", resolve));
    return {
        output: () => output,
        async waitFor(line, ms) {
            for (let waited = 0; !output.includes(line); waited += 500) {
                if (waited >= ms || child.exitCode !== null) return false;
                await sleep(500);
            }
            return true;
        },
        async quit() {
            child.kill("SIGTERM");
            const late = setTimeout(() => child.kill("SIGKILL"), 15_000);
            await exited;
            clearTimeout(late);
        },
    };
};

const becomes = async (version, ms) => {
    for (let waited = 0; versionOf(installed) !== version; waited += 1000) {
        if (waited >= ms) return false;
        await sleep(1000);
    }
    return true;
};

let app = null;
try {
    execFileSync("ditto", [build(current), installed]);
    const newer = build(next);
    const zip = `Genos-${next}.zip`;
    execFileSync("ditto", [
        "-c",
        "-k",
        "--sequesterRsrc",
        "--keepParent",
        newer,
        join(served, zip),
    ]);
    writeFileSync(
        join(served, `updates-mac-${arch}.json`),
        JSON.stringify(
            updateFeed({ version: next, url: `${feed}/${zip}`, date: new Date().toISOString() })
        )
    );

    console.log(`Starting ${current}; it should find ${next}.`);
    app = run();
    if (!(await app.waitFor("genos-desktop: update-ready", 240_000))) {
        throw new Error("The newer version was not downloaded");
    }
    await app.quit();
    app = null;
    let how = "when the app was quit";
    if (!(await becomes(next, 90_000))) {
        // Electron also promises it at the next start.
        app = run();
        await sleep(20_000);
        await app.quit();
        app = null;
        how = "at the next start";
        if (!(await becomes(next, 90_000))) {
            throw new Error(`Still ${versionOf(installed)}, not ${next}`);
        }
    }
    execFileSync("codesign", ["--verify", "--deep", "--strict", installed], { stdio: "inherit" });
    console.log(`UPDATED: ${current} became ${next} ${how}.`);

    // The replaced app starts.
    app = run();
    if (!(await app.waitFor("genos-desktop: window-shown", 60_000))) {
        throw new Error("The updated app did not open its window");
    }
    await app.quit();
    app = null;
    console.log("The updated app opens.");
} catch (error) {
    const log = join(
        homedir(),
        "Library",
        "Caches",
        "dev.genosai.desktop.ShipIt",
        "ShipIt_stderr.log"
    );
    if (existsSync(log)) console.log(readFileSync(log, "utf8").slice(-4000));
    throw error;
} finally {
    writeFileSync("package.json", manifest);
    await app?.quit();
    server.close();
    execFileSync("rm", ["-rf", installed, served]);
}
