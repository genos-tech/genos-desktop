import type { MenuItemConstructorOptions } from "electron";

export type MenuActions = {
    openGenos(): void;
    quickCapture(): void;
    settings(): void;
    back(): void;
    forward(): void;
    find(): void;
    findNext(forward: boolean): void;
    quit(): void;
    checkForUpdates(): void;
    restartToUpdate(): void;
};

/** Null in a build without automatic updates: its menus name none. */
export type MenuUpdate = { ready: boolean } | null;

const restartItem = (actions: MenuActions): MenuItemConstructorOptions => ({
    id: "restart-update",
    label: "Restart to update Genos",
    click: () => actions.restartToUpdate(),
});

/** The menu under the menu bar icon. */
export const trayMenu = (
    shortcut: { current: string; registered: boolean },
    actions: MenuActions,
    update: MenuUpdate = null,
    /** Named beside "Open Genos" on Windows and Linux, where the icon has no number of its own. */
    unread = 0
): MenuItemConstructorOptions[] => [
    {
        id: "open",
        label: unread ? `Open Genos (${unread} unread)` : "Open Genos",
        click: () => actions.openGenos(),
    },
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
    ...(update?.ready ? [restartItem(actions)] : []),
    { id: "quit", label: "Quit Genos", click: () => actions.quit() },
];

/** Added to the Edit menu, whose own items are Electron's. */
export const findItems = (actions: MenuActions): MenuItemConstructorOptions[] => [
    { type: "separator" },
    { id: "find", label: "Find…", accelerator: "CommandOrControl+F", click: () => actions.find() },
    {
        id: "find-next",
        label: "Find Next",
        accelerator: "CommandOrControl+G",
        click: () => actions.findNext(true),
    },
    {
        id: "find-previous",
        label: "Find Previous",
        accelerator: "Shift+CommandOrControl+G",
        click: () => actions.findNext(false),
    },
];

/** The application menu. Without an Edit menu a Mac app cannot copy or paste with the keyboard. */
export const appMenu = (
    options: { isMac: boolean; isPackaged: boolean; update?: MenuUpdate },
    actions: MenuActions
): MenuItemConstructorOptions[] => {
    const settingsItem: MenuItemConstructorOptions = {
        label: "Settings…",
        accelerator: "CommandOrControl+,",
        click: () => actions.settings(),
    };
    const updateItems: MenuItemConstructorOptions[] = !options.update
        ? []
        : options.update.ready
          ? [restartItem(actions)]
          : [
                {
                    id: "check-updates",
                    label: "Check for Updates…",
                    click: () => actions.checkForUpdates(),
                },
            ];
    const first: MenuItemConstructorOptions = options.isMac
        ? {
              role: "appMenu",
              submenu: [
                  { role: "about" },
                  ...updateItems,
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
