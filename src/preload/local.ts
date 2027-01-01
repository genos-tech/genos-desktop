/** The bridge for the app's own pages (quick capture, settings, no network). */
import { contextBridge, ipcRenderer } from "electron";

import { Channel, type CaptureKind, type CaptureResult } from "../shared/protocol.js";

contextBridge.exposeInMainWorld("genosLocal", {
    screenPictures: () => ipcRenderer.invoke(Channel.screensGet),
    answerScreen: (screen: number | null) => ipcRenderer.invoke(Channel.screensAnswer, screen),

    find: (text: string) => ipcRenderer.send(Channel.findQuery, text),
    findStep: (forward: boolean) => ipcRenderer.send(Channel.findStep, forward),
    findClose: () => ipcRenderer.send(Channel.findClose),
    onFindShown: (callback: (theme: unknown) => void) => {
        ipcRenderer.on(Channel.findShown, (_event, theme) => callback(theme));
    },
    onFindCount: (callback: (count: unknown) => void) => {
        ipcRenderer.on(Channel.findCount, (_event, count) => callback(count));
    },
    onFindTheme: (callback: (theme: unknown) => void) => {
        ipcRenderer.on(Channel.findTheme, (_event, theme) => callback(theme));
    },

    loadCapture: () => ipcRenderer.invoke(Channel.captureLoad),
    keepDraft: (kind: CaptureKind, text: string) =>
        ipcRenderer.invoke(Channel.captureDraft, { kind, text }),
    save: (kind: CaptureKind, text: string): Promise<CaptureResult> =>
        ipcRenderer.invoke(Channel.captureSave, { kind, text }),
    hide: () => ipcRenderer.send(Channel.captureHide),
    openGenos: () => ipcRenderer.send(Channel.captureOpenGenos),
    onShown: (callback: (state: unknown) => void) => {
        ipcRenderer.on(Channel.captureShown, (_event, state) => callback(state));
    },
    onLate: (callback: (result: CaptureResult, kind: CaptureKind) => void) => {
        ipcRenderer.on(Channel.captureLate, (_event, result, kind) => callback(result, kind));
    },

    settings: () => ipcRenderer.invoke(Channel.settingsGet),
    setShortcut: (accelerator: string) =>
        ipcRenderer.invoke(Channel.settingsSetShortcut, accelerator),
    setRecording: (recording: boolean) => ipcRenderer.invoke(Channel.settingsRecording, recording),
    resetShortcut: () => ipcRenderer.invoke(Channel.settingsReset),
    setNotifications: (on: boolean) => ipcRenderer.invoke(Channel.settingsSetNotifications, on),
    setMedia: (answer: string) => ipcRenderer.invoke(Channel.settingsSetMedia, answer),
    setStartAtLogin: (on: boolean) => ipcRenderer.invoke(Channel.settingsSetStartAtLogin, on),
    setSound: (choice: string) => ipcRenderer.invoke(Channel.settingsSetSound, choice),
    chooseSound: () => ipcRenderer.invoke(Channel.settingsChooseSound),
    saveSound: (bytes: Uint8Array) => ipcRenderer.invoke(Channel.settingsSaveSound, bytes),
    soundData: () => ipcRenderer.invoke(Channel.settingsSoundData),
    testSound: () => ipcRenderer.invoke(Channel.settingsTestSound),
});
