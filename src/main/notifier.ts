/**
 * The notifications the app raises for the Genos page, each with the sound the person chose.
 * The computer plays it with the notification, so its Do Not Disturb holds back both.
 */
import { SOUND_GAP_MS, type SoundChoice } from "../shared/sound.js";
import { createRateLimit } from "./security.js";
import type { PageNotification } from "./validate.js";

export type ShownNotification = {
    show(): void;
    close(): void;
    on(event: "click", listener: () => void): unknown;
};

export type NotificationOptions = PageNotification & { silent: boolean; sound?: string };

/** How many are held for their click. Older ones only bring the app forward. */
const HELD = 100;

export const createNotifier = (options: {
    create: (notification: NotificationOptions) => ShownNotification;
    choice: () => SoundChoice;
    soundName: (choice: SoundChoice) => string | undefined;
    clicked: (id: string) => void;
    now?: () => number;
}) => {
    const maySound = createRateLimit(1, SOUND_GAP_MS, options.now);
    const held = new Map<string, ShownNotification>();

    return {
        show(notification: PageNotification): void {
            const choice = options.choice();
            const silent = choice === "none" || !maySound();
            const sound = silent ? undefined : options.soundName(choice);
            const shown = options.create({ ...notification, silent, sound });
            shown.on("click", () => {
                held.delete(notification.id);
                options.clicked(notification.id);
                shown.close();
            });
            held.delete(notification.id);
            held.set(notification.id, shown);
            if (held.size > HELD) held.delete(held.keys().next().value!);
            shown.show();
        },
    };
};
