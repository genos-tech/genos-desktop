/**
 * What the person sees of a browser sign-in: the start from a button on the Genos page, the wait,
 * and the way back. The rules are in appSignIn.ts; the page does the swap.
 */
import type { AppSignIn, Finished, Kind } from "./appSignIn.js";
import type { MacReturn, WindowEnd } from "./macReturn.js";
import {
    APP_REDIRECT_URI,
    parseLoginStart,
    type ConnectProvider,
    type Provider,
    type ReturnAddress,
} from "./security.js";
import type { SignInAnswer } from "./validate.js";

export type SignInQuestion =
    | { step: "check" }
    | {
          step: "finish";
          kind: Kind;
          code: string;
          codeVerifier: string;
          clientId: string;
          redirectUri: string;
      };

const CHECK_MS = 10_000;
/** Longer than the page's own requests take, so a slow answer is not called a failure. */
const FINISH_MS = 60_000;

const NAMES: Record<Provider, string> = { google: "Google", github: "GitHub", apple: "Apple" };

export type Notice = {
    message: string;
    detail?: string;
    buttons?: string[];
    /** Takes the notice away, for a wait that is over. */
    signal?: AbortSignal;
};

export const createSignInController = (options: {
    apiOrigin: string;
    flow: AppSignIn;
    ask: (question: SignInQuestion, timeoutMs: number) => Promise<SignInAnswer | null>;
    /** A dialog over the Genos window; answers with the button pressed. */
    notify: (notice: Notice) => Promise<number>;
    /** The note from before the app could sign in this way. */
    unavailable: () => void;
    /** Opens a path of the Genos site in its window. */
    load: (path: string) => void;
    show: () => void;
    /** The workspace path the window shows, or null. */
    currentPath: () => string | null;
    /** Apple's sign-in window, on a Mac that can use it (MIP-4061). */
    macReturn?: Pick<MacReturn, "address" | "close">;
}) => {
    const { apiOrigin, flow, ask, notify, unavailable, load, show, currentPath, macReturn } =
        options;
    let waiting: AbortController | null = null;
    let starting = false;
    let connecting: ConnectProvider | null = null;
    /** The sign-in under way, to start it again in the browser. Null for a connect. */
    let login: ReturnType<typeof parseLoginStart> = null;

    const stopWaiting = () => {
        waiting?.abort();
        waiting = null;
    };

    /** Says that the browser is where to go on, until the answer comes back. */
    const wait = (kind: Kind, provider: Provider) => {
        stopWaiting();
        const mine = (waiting = new AbortController());
        const again = kind === "login" ? ["OK", "Open the browser again"] : ["OK"];
        const what = kind === "login" ? "signing in" : `connecting ${NAMES[provider]}`;
        void notify({
            message: `Finish ${what} in your browser.`,
            detail: "Genos opened your browser. Come back here when you are done there.",
            buttons: again,
            signal: mine.signal,
        }).then((button) => {
            if (button === 1 && !mine.signal.aborted) flow.openAgain();
        });
    };

    const couldNotStart = () =>
        void notify({
            message: "Genos could not start the sign-in.",
            detail: "Check your connection and try again.",
        });

    const returnAddress = async (): Promise<ReturnAddress> =>
        (await macReturn?.address()) ?? APP_REDIRECT_URI;

    /** Starts it, with the https return where that works and else with the app's own address. */
    const startLogin = async (wanted: NonNullable<typeof login>): Promise<boolean> => {
        const address = await returnAddress();
        if (flow.startLogin(wanted, address)) return true;
        return address !== APP_REDIRECT_URI && flow.startLogin(wanted);
    };

    const couldNotOpen = () =>
        void notify({
            message: "Genos could not open your browser.",
            detail: "Try again in a moment.",
        });

    const failurePath = (reason: string) => `/oauth/success?error=${encodeURIComponent(reason)}`;
    const successPath = (next: string) => `/oauth/success#next=${encodeURIComponent(next)}`;

    return {
        /** The page is on its way to a provider sign-in, which this window must not do. */
        async providerPage(url: string): Promise<void> {
            const wanted = parseLoginStart(url, apiOrigin);
            if (!wanted) return unavailable();
            if (starting) return;
            starting = true;
            try {
                const answer = await ask({ step: "check" }, CHECK_MS);
                if (answer?.ok) {
                    login = wanted;
                    if (await startLogin(wanted)) wait("login", wanted.provider);
                    else couldNotStart();
                } else if (answer?.reason === "failed") {
                    couldNotStart();
                } else {
                    unavailable();
                }
            } finally {
                starting = false;
            }
        },

        /** "Connect Google" or "Connect GitHub": what the page needs to get a link. */
        async beginConnect(provider: ConnectProvider) {
            stopWaiting();
            macReturn?.close();
            connecting = provider;
            login = null;
            return flow.beginConnect(provider, await returnAddress());
        },

        /** The page has the server's link: open it in the browser. */
        openConnect(url: unknown): boolean {
            if (!connecting) return false;
            if (!flow.openConnect(url)) {
                couldNotOpen();
                return false;
            }
            wait("connect", connecting);
            return true;
        },

        /** Apple's sign-in window is gone. */
        async windowEnded(how: WindowEnd): Promise<void> {
            if (typeof how === "object") return this.returned(how.url);
            stopWaiting();
            if (how === "cancelled") return flow.forget();
            // The window does not work here. A sign-in goes on in the browser; a connect's link
            // holds the https address already, so it is pressed again.
            if (login && flow.startLogin(login)) return wait("login", login.provider);
            flow.forget();
            if (login) couldNotStart();
            else couldNotOpen();
        },

        /** The browser came back, to the app's own address or through Apple's window. */
        async returned(url: string): Promise<void> {
            const done = flow.finish(url);
            if (!done) return;
            stopWaiting();
            show();
            if ("expired" in done) {
                void notify({
                    message: "That took too long.",
                    detail: "Try again from the Genos window.",
                });
            } else if (!("cancelled" in done)) {
                await complete(done);
            }
        },
    };

    async function complete(done: Exclude<Finished, { cancelled: true } | { expired: true }>) {
        const { kind, provider, code, codeVerifier, clientId, redirectUri } = done;
        const answer = await ask(
            { step: "finish", kind, code, codeVerifier, clientId, redirectUri },
            FINISH_MS
        );
        if (!answer) {
            void notify({
                message: `Genos could not confirm the ${kind === "login" ? "sign-in" : "connection"}.`,
                detail: "Try again from the Genos window.",
            });
            return;
        }
        // The web app's own pages say what happened, in the person's language.
        if (!answer.ok) return load(failurePath(answer.reason ?? "failed"));
        // Loaded again to show the new connection, where the person is.
        if (kind === "connect") {
            return load(successPath(currentPath() ?? "/workspace/integrations"));
        }
        load(successPath("/jointeam"));
        const account = answer.account;
        if (account) {
            void notify({
                message: `Signed in to Genos as ${account.email}`,
                detail: account.name
                    ? `${account.name}, with ${NAMES[provider]}.`
                    : `With ${NAMES[provider]}.`,
            });
        }
    }
};
