import type { MenuItemConstructorOptions } from "electron";

export type MenuActions = {
    openGenos(): void;
    quickCapture(): void;
    settings(): void;
    back(): void;
    forward(): void;
    quit(): void;
};

/** The menu under the menu bar icon. */
export const trayMenu = (
    shortcut: { current: string; registered: boolean },
    actions: MenuActions
): MenuItemConstructorOptions[] => [
    { id: "open", label: "Open Genos", click: () => actions.openGenos() },
    {
        id: "capture",
        label: "Quick capture",
        // Shown beside the item. The keys themselves are registered system-wide elsewhere.
        accelerator: shortcut.registered ? shortcut.current : undefined,
        registerAccelerator: false,
        click: () => actions.quickCapture(),
    },
    {
        id: "settings",
        label: shortcut.registered ? "Settings…" : "Settings… (keys in use)",
        click: () => actions.settings(),
    },
    { type: "separator" },
    { id: "quit", label: "Quit Genos", click: () => actions.quit() },
];

/** The application menu. Without an Edit menu a Mac app cannot copy or paste with the keyboard. */
export const appMenu = (
    options: { isMac: boolean; isPackaged: boolean },
    actions: MenuActions
): MenuItemConstructorOptions[] => {
    const settingsItem: MenuItemConstructorOptions = {
        label: "Settings…",
        accelerator: "CommandOrControl+,",
        click: () => actions.settings(),
    };
    const first: MenuItemConstructorOptions = options.isMac
        ? {
              role: "appMenu",
              submenu: [
                  { role: "about" },
                  { type: "separator" },
                  settingsItem,
                  { type: "separator" },
                  { role: "services" },
                  { type: "separator" },
                  { role: "hide" },
                  { role: "hideOthers" },
                  { role: "unhide" },
                  { type: "separator" },
                  { role: "quit" },
              ],
          }
        : {
              label: "Genos",
              submenu: [settingsItem, { type: "separator" }, { role: "quit" }],
          };
    const view: MenuItemConstructorOptions[] = [
        { role: "reload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
    ];
    if (!options.isPackaged) view.push({ role: "toggleDevTools" });
    return [
        first,
        { role: "fileMenu" },
        { role: "editMenu" },
        { label: "View", submenu: view },
        {
            label: "History",
            submenu: [
                { label: "Back", accelerator: "CommandOrControl+[", click: () => actions.back() },
                {
                    label: "Forward",
                    accelerator: "CommandOrControl+]",
                    click: () => actions.forward(),
                },
            ],
        },
        { role: "windowMenu" },
    ];
};
