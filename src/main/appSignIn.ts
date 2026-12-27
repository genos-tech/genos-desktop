/**
 * One sign-in (or "Connect Google" / "Connect GitHub") through the normal browser (MIP-3495).
 *
 * The secret (the PKCE verifier) is made and kept here. The browser gets only its hash. When the
 * browser comes back with a code for our own state, code and secret are given out once, for the
 * signed-in Genos page to swap: the server takes the swap from that page only.
 */
import { createHash, randomBytes } from "node:crypto";

import {
    APP_CLIENT_ID,
    APP_REDIRECT_URI,
    parseAppReturn,
    parseConnectUrl,
    type ConnectProvider,
    type Provider,
    type ReturnAddress,
} from "./security.js";

/** Longer than the server waits for any step, so the server's answer is the one that counts. */
export const SIGN_IN_MS = 15 * 60 * 1000;

export type Kind = "login" | "connect";

export type AppParams = {
    client_id: string;
    redirect_uri: ReturnAddress;
    code_challenge: string;
    code_challenge_method: "S256";
    state: string;
};

export type Finished = { kind: Kind; provider: Provider } & (
    | { cancelled: true }
    | { expired: true }
    | { code: string; codeVerifier: string; clientId: string; redirectUri: string }
);

type Pending = {
    kind: Kind;
    provider: Provider;
    verifier: string;
    state: string;
    /** Where this one comes back: a return to any other address is not its answer. */
    redirectUri: ReturnAddress;
    /** The browser was opened: only then can a return belong to it. */
    opened: boolean;
    until: number;
};

export const createAppSignIn = (options: {
    apiOrigin: string;
    /**
     * Opens the normal browser, or Apple's sign-in window for the https return. False when it was
     * not opened.
     */
    open: (url: string, redirectUri: ReturnAddress) => boolean;
    /** 43 URL-safe characters from the system's random source. */
    random?: () => string;
}) => {
    const { apiOrigin, open } = options;
    const random = options.random ?? (() => randomBytes(32).toString("base64url"));
    let pending: Pending | null = null;

    /** A new secret and state. An earlier start is forgotten. */
    const begin = (kind: Kind, provider: Provider, redirectUri: ReturnAddress): AppParams => {
        const verifier = random();
        const state = random();
        pending = {
            kind,
            provider,
            verifier,
            state,
            redirectUri,
            opened: false,
            until: Date.now() + SIGN_IN_MS,
        };
        return {
            client_id: APP_CLIENT_ID,
            redirect_uri: redirectUri,
            code_challenge: createHash("sha256").update(verifier).digest("base64url"),
            code_challenge_method: "S256",
            state,
        };
    };

    let lastUrl = "";
    const openInBrowser = (url: string): boolean => {
        if (!pending || !open(url, pending.redirectUri)) return false;
        pending.opened = true;
        lastUrl = url;
        return true;
    };

    return {
        startLogin(
            login: { provider: Provider; acceptedTerms: boolean },
            redirectUri: ReturnAddress = APP_REDIRECT_URI
        ): boolean {
            const url = new URL(`/api/v2/oauth/app/${login.provider}/start/`, apiOrigin);
            for (const [name, value] of Object.entries(
                begin("login", login.provider, redirectUri)
            )) {
                url.searchParams.set(name, value);
            }
            if (login.acceptedTerms) url.searchParams.set("accepted_terms", "true");
            return openInBrowser(url.href);
        },

        /** What the signed-in page sends the server to get a start link. */
        beginConnect(
            provider: ConnectProvider,
            redirectUri: ReturnAddress = APP_REDIRECT_URI
        ): AppParams {
            return begin("connect", provider, redirectUri);
        },

        /** Opens that link, if it is the server's own for the connect just begun. */
        openConnect(url: unknown): boolean {
            if (pending?.kind !== "connect" || pending.opened) return false;
            // Only `beginConnect` makes a pending connect, so this is one of its providers.
            const link = parseConnectUrl(url, apiOrigin, pending.provider as ConnectProvider);
            return !!link && openInBrowser(link);
        },

        /** The same address once more, for a browser tab that was closed. */
        openAgain(): void {
            // A connect's link works once, so only a sign-in can be opened again.
            if (pending?.kind === "login" && pending.opened) open(lastUrl, pending.redirectUri);
        },

        /** The person closed Apple's window: nothing waits any more. */
        forget(): void {
            pending = null;
        },

        /** The browser came back. Null for anything that is not the answer to our start. */
        finish(url: string): Finished | null {
            const waiting = pending;
            const back = waiting ? parseAppReturn(url, waiting.redirectUri) : null;
            if (!back || !waiting?.opened || back.state !== waiting.state) return null;
            pending = null;
            const { kind, provider, verifier, redirectUri } = waiting;
            if (Date.now() > waiting.until) return { kind, provider, expired: true };
            if ("error" in back) return { kind, provider, cancelled: true };
            return {
                kind,
                provider,
                code: back.code,
                codeVerifier: verifier,
                clientId: APP_CLIENT_ID,
                redirectUri,
            };
        },
    };
};

export type AppSignIn = ReturnType<typeof createAppSignIn>;
