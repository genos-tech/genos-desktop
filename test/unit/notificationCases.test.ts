/**
 * Every notification reaches the Mac as the list says (MIP-4125).
 *
 * The page decides what to raise, and genos-frontend tests that. Here each one goes through the
 * real bridge and the real main process code to what the system is asked to show, and its click
 * goes back. The list belongs to genos-api; `npm run notification-cases` copies it here.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createNotifier, type NotificationOptions } from "../../src/main/notifier.js";
import { parseNotification } from "../../src/main/validate.js";
import { Channel } from "../../src/shared/protocol.js";

type Words = { title: string; text?: string };
type Answer = string | { shows: string };
type Case = {
    id: string;
    shows: string;
    differs?: Record<string, Answer>;
    words?: { card?: Words | null; message?: Words | null };
};
const list = JSON.parse(
    readFileSync(new URL("./notification-cases/notification_cases.json", import.meta.url), "utf8")
) as { patterns: Record<string, Record<string, Answer>>; cases: Case[] };

const onTheMac = (one: Case): string => {
    const answer = one.differs?.mac_app ?? list.patterns[one.shows]!.mac_app!;
    return typeof answer === "string" ? answer : answer.shows;
};
const raised = list.cases.filter((one) => onTheMac(one) !== "nothing");
/** The page's own words, or the server's where the page has none. */
const wordsOf = (one: Case) => one.words?.message ?? one.words?.card;

type Bridge = { notify(notification: unknown, onClick?: () => void): void };
const electron = vi.hoisted(() => ({
    bridge: null as unknown,
    toMain: new Map<string, (value: unknown) => void>(),
    toPage: new Map<string, (event: unknown, value: unknown) => void>(),
}));
vi.mock("electron", () => ({
    contextBridge: {
        exposeInMainWorld: (_name: string, bridge: unknown) => (electron.bridge = bridge),
    },
    ipcRenderer: {
        on: (channel: string, fn: (event: unknown, value: unknown) => void) =>
            electron.toPage.set(channel, fn),
        send: (channel: string, value: unknown) =>
            electron.toMain.get(channel)?.(structuredClone(value)),
        invoke: async () => undefined,
    },
    webFrame: { getZoomFactor: () => 1 },
}));

const shown: (NotificationOptions & { click: () => void })[] = [];

beforeAll(async () => {
    const page = { location: { origin: "https://genosai.dev" } };
    vi.stubGlobal("window", Object.assign(page, { top: page }));
    vi.stubGlobal("location", page.location);
    process.argv.push("--genos-origin=https://genosai.dev");
    await import("../../src/preload/site.js");
    process.argv.pop();
    const notifier = createNotifier({
        create: (options) => {
            let click = () => undefined as void;
            return {
                show: () => shown.push({ ...options, click: () => click() }),
                close: () => undefined,
                on: (_event, listener) => (click = listener),
            };
        },
        choice: () => "system",
        soundName: () => undefined,
        clicked: (id) => electron.toPage.get(Channel.siteNotifyClicked)?.({}, id),
    });
    electron.toMain.set(Channel.siteNotify, (value) => {
        const notification = parseNotification(value);
        if (notification) notifier.show(notification);
    });
});
afterAll(() => vi.unstubAllGlobals());

const raise = (one: Case, onClick: () => void) => {
    const { title, text = "" } = wordsOf(one)!;
    (electron.bridge as Bridge).notify({ title, body: text, tag: one.id }, onClick);
};

describe("the notifications of the Mac app", () => {
    it("has the words of every case it shows", () => {
        expect(raised.length).toBeGreaterThan(50);
        expect(raised.filter((one) => !wordsOf(one)?.title).map(({ id }) => id)).toEqual([]);
    });

    it.each(raised.map((one) => [one.id, one] as const))("%s", async (_id, one) => {
        shown.length = 0;
        const opened = vi.fn();
        raise(one, opened);
        await vi.waitFor(() => expect(shown).toHaveLength(1));
        const { title, text = "" } = wordsOf(one)!;
        expect(shown[0]).toMatchObject({ title, body: text });
        shown[0]!.click();
        expect(opened).toHaveBeenCalledOnce();
    });

    it("shows all of them when they come at once, and each click opens its own", async () => {
        shown.length = 0;
        const opened: string[] = [];
        for (const one of raised) raise(one, () => opened.push(one.id));
        await vi.waitFor(() => expect(shown).toHaveLength(raised.length));
        for (const one of shown) one.click();
        expect(opened).toEqual(raised.map(({ id }) => id));
    });
});
