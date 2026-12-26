import { describe, expect, it, vi } from "vitest";

import {
    createAutoUpdate,
    feedUrl,
    isAllowedFeed,
    type Message,
} from "../../src/main/autoUpdate.js";

const fake = () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const updater = {
        setFeedURL: vi.fn(),
        checkForUpdates: vi.fn(),
        quitAndInstall: vi.fn(),
        on: (event: string, listener: (...args: never[]) => void) =>
            listeners.set(event, listener as (...args: unknown[]) => void),
    };
    return { updater, emit: (event: string, ...args: unknown[]) => listeners.get(event)!(...args) };
};

const setUp = (answer = false) => {
    const { updater, emit } = fake();
    const told: Message[] = [];
    const calls: string[] = [];
    const askRestart = vi.fn(async () => answer);
    const autoUpdate = createAutoUpdate({
        updater,
        feed: "https://genosai.dev/desktop/updates-mac-arm64.json",
        tell: (message) => told.push(message),
        askRestart,
        changed: () => calls.push("changed"),
        beforeRestart: () => calls.push("before-restart"),
        log: () => {},
    });
    return { updater, emit, told, calls, askRestart, autoUpdate };
};

const downloaded = (emit: (event: string, ...args: unknown[]) => void) =>
    emit("update-downloaded", {}, "", "Genos 0.2.0");

describe("the update address", () => {
    it("is the Genos site, or a feed on this computer", () => {
        expect(isAllowedFeed("https://genosai.dev/desktop")).toBe(true);
        expect(isAllowedFeed("http://127.0.0.1:5000")).toBe(true);
    });
    it.each([
        "",
        "http://genosai.dev/desktop",
        "http://localhost:5000",
        "file:///tmp/feed",
        "https://user:pass@genosai.dev/desktop",
        "https://genosai.dev/desktop?x=1",
        "not an address",
    ])("refuses %j", (base) => expect(isAllowedFeed(base)).toBe(false));
    it("names the feed of the processor", () => {
        expect(feedUrl("https://genosai.dev/desktop/", "x64")).toBe(
            "https://genosai.dev/desktop/updates-mac-x64.json"
        );
    });
});

describe("automatic updates", () => {
    it("reads the feed as a list", () => {
        const { updater } = setUp();
        expect(updater.setFeedURL).toHaveBeenCalledWith({
            url: "https://genosai.dev/desktop/updates-mac-arm64.json",
            serverType: "json",
        });
    });

    it("says nothing about a look the person did not ask for", () => {
        const { autoUpdate, emit, told, updater } = setUp();
        autoUpdate.check();
        emit("update-not-available");
        autoUpdate.check();
        emit("error", new Error("offline"));
        expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
        expect(told).toEqual([]);
    });

    it("answers the person's look", () => {
        const { autoUpdate, emit, told } = setUp();
        autoUpdate.check(true);
        emit("update-not-available");
        autoUpdate.check(true);
        emit("error", new Error("offline"));
        autoUpdate.check(true);
        emit("update-available");
        expect(told.map((each) => each.message)).toEqual([
            "Genos is up to date.",
            "Genos could not get the new version.",
            "Genos is downloading a new version.",
        ]);
    });

    it("says where an app that cannot replace itself has to be", () => {
        const { autoUpdate, emit, told } = setUp();
        autoUpdate.check(true);
        emit("error", new Error("Cannot update while running on a read-only volume."));
        expect(told[0]!.detail).toContain("Applications folder");
    });

    it("does not look again while it looks or downloads", () => {
        const { autoUpdate, emit, updater, told } = setUp();
        autoUpdate.check();
        autoUpdate.check();
        emit("update-available");
        autoUpdate.check();
        autoUpdate.check(true);
        expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
        expect(told).toEqual([{ message: "Genos is downloading a new version." }]);
    });

    it("offers a restart once the download is here, and leaves the app alone on Later", async () => {
        const { autoUpdate, emit, askRestart, updater, calls } = setUp(false);
        autoUpdate.check();
        expect(autoUpdate.ready).toBe(false);
        emit("update-available");
        downloaded(emit);
        await vi.waitFor(() => expect(askRestart).toHaveBeenCalledWith("Genos 0.2.0"));
        expect(autoUpdate.ready).toBe(true);
        expect(calls).toEqual(["changed"]);
        expect(updater.quitAndInstall).not.toHaveBeenCalled();
    });

    it("lets its windows go before it restarts", async () => {
        const { emit, updater, calls } = setUp(true);
        downloaded(emit);
        await vi.waitFor(() => expect(updater.quitAndInstall).toHaveBeenCalled());
        expect(calls).toEqual(["changed", "before-restart"]);
    });

    it("stays ready after a later failure, and offers it again when asked", async () => {
        const { autoUpdate, emit, askRestart } = setUp();
        downloaded(emit);
        emit("error", new Error("offline"));
        autoUpdate.check(true);
        expect(autoUpdate.ready).toBe(true);
        expect(askRestart).toHaveBeenCalledTimes(2);
    });

    it("does not restart without a download", () => {
        const { autoUpdate, updater } = setUp();
        autoUpdate.restart();
        expect(updater.quitAndInstall).not.toHaveBeenCalled();
    });
});
