import type { WebPreferences } from "electron";

/** The settings every window is made with. No window is created without them. */
export const windowPreferences = (options: {
    preload: string;
    partition: string;
    isPackaged: boolean;
    args?: string[];
}): WebPreferences => ({
    preload: options.preload,
    partition: options.partition,
    additionalArguments: options.args ?? [],
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    nodeIntegrationInWorker: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    experimentalFeatures: false,
    webviewTag: false,
    navigateOnDragDrop: false,
    safeDialogs: true,
    devTools: !options.isPackaged,
});
