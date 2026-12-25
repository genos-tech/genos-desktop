import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron, type ElectronApplication, type Page } from "@playwright/test";

export const newDataDir = () => mkdtempSync(join(tmpdir(), "genos-desktop-e2e-"));

export const launch = async (
    origin: string,
    dataDir = newDataDir(),
    env: Record<string, string> = {},
    switches: string[] = []
) => {
    const app = await _electron.launch({
        args: ["-r", "./test/e2e/preload.cjs", ...switches, "."],
        // Playwright would force the light scheme; the app follows the system.
        colorScheme: null,
        env: {
            ...(process.env as Record<string, string>),
            GENOS_DESKTOP_URL: origin,
            GENOS_DESKTOP_DATA_DIR: dataDir,
            // Never the person's own Library/Sounds.
            GENOS_DESKTOP_SOUNDS_DIR: join(dataDir, "Sounds"),
            ...env,
        },
    });
    // What would leave the app is written down instead of opening anything.
    await app.evaluate(({ shell, dialog }) => {
        const record = { external: [] as string[], dialogs: [] as string[] };
        Object.assign(globalThis, { record });
        shell.openExternal = async (url: string) => void record.external.push(url);
        dialog.showMessageBox = (async (...args: unknown[]) => {
            const options = args[args.length - 1] as { message: string };
            record.dialogs.push(options.message);
            return { response: 1, checkboxChecked: false };
        }) as typeof dialog.showMessageBox;
    });
    return app;
};

export const recorded = (app: ElectronApplication) =>
    app.evaluate(
        () =>
            (globalThis as unknown as { record: { external: string[]; dialogs: string[] } }).record
    );

/** The window whose address contains `part`, once it is there. */
export const pageFor = async (app: ElectronApplication, part: string): Promise<Page> => {
    const found = () => app.windows().find((window) => window.url().includes(part));
    const deadline = Date.now() + 30_000;
    while (!found()) {
        if (Date.now() > deadline) {
            const shown = app.windows().map((window) => window.url());
            throw new Error(`No window shows ${part}. Windows: ${shown.join(" ") || "none"}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const page = found()!;
    await page.waitForLoadState("load");
    return page;
};

type TestHandle = {
    openCapture(): void;
    openSettings(): void;
    showSite(): void;
    shortcutState(): { shortcut: string; registered: boolean };
    trayMenu(): { id?: string; label?: string }[];
};

export const call = <K extends "openCapture" | "openSettings" | "showSite" | "shortcutState">(
    app: ElectronApplication,
    name: K
): Promise<ReturnType<TestHandle[K]>> =>
    app.evaluate(
        (_electron, key) =>
            (globalThis as unknown as { genosTest: Record<string, () => unknown> }).genosTest[
                key
            ]!(),
        name
    ) as Promise<ReturnType<TestHandle[K]>>;

export const isShown = (app: ElectronApplication, part: string) =>
    app.evaluate(
        ({ BrowserWindow }, text) =>
            BrowserWindow.getAllWindows()
                .find((window) => window.webContents.getURL().includes(text))
                ?.isVisible() ?? false,
        part
    );
