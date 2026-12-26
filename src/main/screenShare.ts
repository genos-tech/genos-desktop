/**
 * What a call in the Genos page may see of the screen. The person is asked at the permission step,
 * which every way of capturing the screen passes; not every way reaches the display media handler.
 * Never the computer's sound.
 */
import { isGenosUrl } from "./security.js";

type Frame = object | null;

export type ScreenQuestion = {
    type: "question";
    message: string;
    detail: string;
    buttons: string[];
    defaultId: number;
    cancelId: number;
};

/** With the system's own picker, what to share is chosen there, after this question. */
export const screenQuestion = (screens: number, systemPicker: boolean): ScreenQuestion => {
    const share = systemPicker
        ? ["Choose what to share"]
        : screens === 1
          ? ["Share screen"]
          : Array.from({ length: screens }, (_, index) => `Share screen ${index + 1}`);
    return {
        type: "question",
        message: "Share your screen in this huddle?",
        detail: "The others see everything on the screen you share, notifications too.",
        buttons: [...share, "Cancel"],
        // Enter and Escape share nothing.
        defaultId: share.length,
        cancelId: share.length,
    };
};

export const createScreenShare = <Source extends { id: string; name: string }>(options: {
    origin: string;
    /** True where the system has a picker of its own (macOS 15 and later). */
    systemPicker: boolean;
    /** The top frame of the Genos window. */
    siteFrame: () => Frame;
    screens: () => Promise<Source[]>;
    /** Asks with a picture of each screen, where the app shows them; for two screens or more. */
    pickScreen?: (screens: Source[]) => Promise<number | null>;
    choose: (question: ScreenQuestion) => Promise<number>;
}) => {
    let asking = false;
    /** The screen the person said yes to, until the page takes it. */
    let chosen: Source | undefined;

    const ask = async (): Promise<boolean> => {
        if (options.systemPicker) {
            return (await options.choose(screenQuestion(1, true))) === 0;
        }
        const screens = await options.screens();
        if (!screens.length) return false;
        if (screens.length > 1 && options.pickScreen) {
            const picked = await options.pickScreen(screens);
            chosen = picked === null ? undefined : screens[picked];
            return !!chosen;
        }
        chosen = screens[await options.choose(screenQuestion(screens.length, false))];
        return !!chosen;
    };

    return {
        /** For the permission rule: may this page capture the screen now? Never with sound. */
        async permit(mediaTypes: readonly string[] = []): Promise<boolean> {
            if (asking || mediaTypes.includes("audio")) return false;
            asking = true;
            chosen = undefined;
            try {
                return await ask();
            } catch {
                return false;
            } finally {
                asking = false;
            }
        },
        /** The display media handler. The system's picker, where there is one, takes its place. */
        give(
            request: { frame: Frame; securityOrigin: string; videoRequested: boolean },
            callback: (streams: { video: Source } | null) => void
        ): void {
            const screen = chosen;
            chosen = undefined;
            const fromGenos =
                !!request.frame &&
                request.frame === options.siteFrame() &&
                isGenosUrl(request.securityOrigin, options.origin);
            // The page may be gone by now; then there is nobody to answer.
            try {
                callback(fromGenos && request.videoRequested && screen ? { video: screen } : null);
            } catch {
                // Nothing was shared.
            }
        },
    };
};
