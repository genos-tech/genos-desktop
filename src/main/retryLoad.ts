/** One of the app's own pages that failed to load is loaded again, a few times at most. */

type LoadFailures = {
    on(
        event: "did-fail-load",
        listener: (
            event: unknown,
            code: number,
            description: string,
            url: string,
            isMainFrame: boolean
        ) => void
    ): unknown;
};

/** The load was cancelled, for example by the next one. */
const ABORTED = -3;

export const retryFailedLoads = (
    contents: LoadFailures,
    load: () => void,
    tries = 3,
    later: (run: () => void, ms: number) => unknown = setTimeout
): void => {
    let used = 0;
    contents.on("did-fail-load", (_event, code, _description, _url, isMainFrame) => {
        if (!isMainFrame || code === ABORTED || used >= tries) return;
        used += 1;
        later(load, 200 * used);
    });
};
