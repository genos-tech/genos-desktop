/**
 * `npm audit` that fails on any advisory except the ones written down here. Each entry says why
 * it is accepted; remove it as soon as a fixed version can be installed.
 */
import { spawnSync } from "node:child_process";

const ACCEPTED = {
    // plist, used only by the packaging tool while it writes the app's Info.plist on the build
    // machine, from our own settings. It is not part of the app. The fixed plist (5 and later)
    // does not work with the current @electron/packager.
    "GHSA-rwwr-mcmf-whxp": "build tool only",
};

const audit = (args) => {
    const run = spawnSync("npm", ["audit", "--json", ...args], { encoding: "utf8" });
    const report = JSON.parse(run.stdout);
    if (!report.vulnerabilities) throw new Error(`npm audit did not answer: ${run.stdout}`);
    const found = new Map();
    for (const entry of Object.values(report.vulnerabilities)) {
        for (const via of entry.via) {
            if (typeof via === "object") found.set(via.url, `${via.severity} ${via.name}`);
        }
    }
    return found;
};

// What ships inside the app: nothing is accepted.
const shipped = audit(["--omit=dev"]);
const others = [...audit([])].filter(([url]) => !(url.split("/").pop() in ACCEPTED));

for (const [url, what] of [...shipped, ...others]) console.error(`${what} ${url}`);
if (shipped.size || others.length) process.exit(1);
console.log("No advisory other than the accepted ones.");
