/**
 * The window with a small picture of each screen, for two or more screens on Windows and Linux.
 * The pictures go to this window of the app only, and are dropped with the answer.
 */
type Screen = { thumbnail: { toDataURL(): string } };

export const createScreenPicker = <Window extends { destroy(): void }>(
    /** Shows the window; `closed` is called when it is gone, however it went. */
    open: (count: number, closed: () => void) => Window
) => {
    let question:
        | {
              pictures: string[];
              window?: Window;
              done: (choice: number | null) => void;
          }
        | undefined;

    const finish = (choice: number | null) => {
        const asked = question;
        if (!asked) return;
        question = undefined;
        asked.done(choice);
        asked.window?.destroy();
    };

    return {
        /** The number of the screen the person clicked, or null. */
        pick(screens: readonly Screen[]): Promise<number | null> {
            finish(null);
            return new Promise((done) => {
                const pictures = screens.map((screen) => screen.thumbnail.toDataURL());
                question = { pictures, done };
                question.window = open(screens.length, () => finish(null));
            });
        },
        window: () => question?.window ?? null,
        pictures: () => question?.pictures ?? [],
        /** What the window says: the number of a screen, anything else shares nothing. */
        answer(value: unknown): void {
            const count = question?.pictures.length ?? 0;
            const screen = Number.isInteger(value) ? (value as number) : -1;
            finish(screen >= 0 && screen < count ? screen : null);
        },
    };
};
