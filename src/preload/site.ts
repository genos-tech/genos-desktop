/**
 * The bridge for the Genos page: one function. It exists only in the top frame of the exact
 * Genos address; the main process checks the sender of every message again.
 */
import { contextBridge, ipcRenderer } from "electron";

import { Channel } from "../shared/protocol.js";

const PREFIX = "--genos-origin=";
const origin = process.argv.find((arg) => arg.startsWith(PREFIX))?.slice(PREFIX.length);

type Request = { id: string; kind: string; text: string };
type Answer = { ok: boolean; reason?: string };
type Handler = (request: { kind: string; text: string }) => Promise<Answer>;

let handler: Handler | null = null;

if (origin && window.location.origin === origin && window.top === window) {
    ipcRenderer.on(Channel.siteCapture, async (_event, request: Request) => {
        let answer: Answer = { ok: false, reason: "failed" };
        try {
            if (handler) answer = await handler({ kind: request.kind, text: request.text });
        } catch {
            // The default answer stands: the text is kept.
        }
        ipcRenderer.send(Channel.siteResult, {
            id: request.id,
            ok: answer?.ok === true,
            reason: String(answer?.reason ?? ""),
        });
    });

    contextBridge.exposeInMainWorld("genosDesktop", {
        /**
         * Say how to save a quick capture. Returns a function that takes the handler away again,
         * for when the person signs out.
         */
        onCapture(next: unknown): () => void {
            if (typeof next !== "function") throw new TypeError("onCapture takes a function");
            const mine = next as Handler;
            handler = mine;
            ipcRenderer.send(Channel.siteReady, true);
            return () => {
                if (handler !== mine) return;
                handler = null;
                ipcRenderer.send(Channel.siteReady, false);
            };
        },
    });
}
