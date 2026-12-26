/**
 * The person's answer about the microphone and camera on Windows and Linux, where the system does
 * not ask. Asked once per computer, before their first use; Settings changes it. A Mac asks by
 * itself, and none of this is used there.
 */
import type { MediaAnswer } from "../shared/protocol.js";

export type MediaQuestion = {
    type: "question";
    message: string;
    detail: string;
    buttons: string[];
    defaultId: number;
    cancelId: number;
};

const ALLOW = 0;
const REFUSE = 1;

export const mediaQuestion = (): MediaQuestion => ({
    type: "question",
    message: "Let Genos use your microphone and camera?",
    detail: "They are for huddles. You can change this later in the Settings of this app.",
    buttons: ["Allow", "Don't allow"],
    // Enter and Escape allow nothing.
    defaultId: REFUSE,
    cancelId: REFUSE,
});

export const createMediaAccess = (options: {
    answer: () => MediaAnswer;
    keep: (answer: MediaAnswer) => void;
    /** The button pressed, or null when there was no window to ask in. */
    choose: (question: MediaQuestion) => Promise<number | null>;
}) => {
    let asking: Promise<boolean> | null = null;
    const allowed = (): boolean => options.answer() === "allow";

    const ask = async (): Promise<boolean> => {
        try {
            const button = await options.choose(mediaQuestion());
            if (button === null) return false;
            // Settings may have answered while the question was open.
            if (options.answer() === "ask") options.keep(button === ALLOW ? "allow" : "block");
            return button === ALLOW && allowed();
        } catch {
            return false;
        }
    };

    return {
        /** May the page be told that it has them? Never before a yes. */
        allowed,
        /** For a request to use them: asks the first time. */
        permit(): Promise<boolean> {
            if (options.answer() !== "ask") return Promise.resolve(allowed());
            asking ??= ask().finally(() => (asking = null));
            return asking;
        },
    };
};
