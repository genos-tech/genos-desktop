/** Right-click: Electron has no menu of its own, so copy and paste are offered here. */
import { clipboard, Menu, type MenuItemConstructorOptions, type WebContents } from "electron";

import { isSafeExternalUrl } from "./security.js";

export const addContextMenu = (
    contents: WebContents,
    openExternal: (url: string) => void
): void => {
    contents.on("context-menu", (_event, params) => {
        const items: MenuItemConstructorOptions[] = [];
        for (const word of params.dictionarySuggestions) {
            items.push({ label: word, click: () => contents.replaceMisspelling(word) });
        }
        if (items.length) items.push({ type: "separator" });
        if (params.isEditable) {
            items.push({ role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" });
        } else if (params.selectionText) {
            items.push({ role: "copy" });
        }
        if (params.linkURL && isSafeExternalUrl(params.linkURL)) {
            items.push(
                { label: "Copy link", click: () => clipboard.writeText(params.linkURL) },
                { label: "Open link in browser", click: () => openExternal(params.linkURL) }
            );
        }
        if (items.length) Menu.buildFromTemplate(items).popup();
    });
};
