/**
 * The small decisions of a Mac release, kept out of the workflow so that they can be tested.
 *
 *   node scripts/release/release.mjs version            prints the version, after checking its form
 *   node scripts/release/release.mjs electron           fails when this Electron gets no more fixes
 *   node scripts/release/release.mjs feed <arch> <dir>  writes <dir>/updates-mac-<arch>.json
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RELEASES = "https://github.com/genos-tech/genos-desktop/releases/download";
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

export const checkVersion = (version) => {
    if (!VERSION.test(version)) throw new Error(`Not a release version: ${version}`);
    return version;
};

/** The names of a release's files. The .dmg names never change: the download page links them. */
export const assetNames = (arch, version) => ({
    dmg: `Genos-mac-${arch}.dmg`,
    zip: `Genos-mac-${arch}-${checkVersion(version)}.zip`,
    feed: `updates-mac-${arch}.json`,
});

/** What the running app reads (Squirrel.Mac's "json" form). `url` is where its zip is. */
export const updateFeed = ({ version, url, date }) => ({
    currentRelease: checkVersion(version),
    releases: [
        {
            version,
            updateTo: { version, url, name: `Genos ${version}`, notes: "", pub_date: date },
        },
    ],
});

export const releaseZipUrl = (arch, version) =>
    `${RELEASES}/v${version}/${assetNames(arch, version).zip}`;

/** Electron fixes its latest three major versions only. */
export const electronIsSupported = (current, published) => {
    const major = (version) => Number(version.split(".")[0]);
    const latest = Math.max(...published.filter((v) => VERSION.test(v)).map(major));
    return major(current) >= latest - 2;
};

const packageVersion = () => checkVersion(JSON.parse(readFileSync("package.json", "utf8")).version);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [command, arch, dir] = process.argv.slice(2);
    if (command === "version") {
        console.log(packageVersion());
    } else if (command === "electron") {
        const current = JSON.parse(readFileSync("node_modules/electron/package.json")).version;
        const published = JSON.parse(
            execFileSync("npm", ["view", "electron", "versions", "--json"], { encoding: "utf8" })
        );
        if (!electronIsSupported(current, published)) {
            throw new Error(`Electron ${current} gets no more fixes: move to a newer one first.`);
        }
        console.log(`Electron ${current} still gets fixes.`);
    } else if (command === "feed" && arch && dir) {
        const version = packageVersion();
        const feed = updateFeed({
            version,
            url: releaseZipUrl(arch, version),
            date: new Date().toISOString(),
        });
        writeFileSync(join(dir, assetNames(arch, version).feed), JSON.stringify(feed, null, 4));
    } else {
        throw new Error("Usage: release.mjs version | electron | feed <arch> <dir>");
    }
}
