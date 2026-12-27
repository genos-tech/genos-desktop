/**
 * How a Mac build is signed, read from the environment. The release workflow sets these after it
 * has put the certificate into a keychain of its own; without them a build is signed "ad hoc"
 * (forge.config.ts). No value is ever in the repository.
 *
 * - GENOS_SIGN_IDENTITY: which certificate in the keychain (its fingerprint).
 * - GENOS_KEYCHAIN: that keychain.
 * - APPLE_API_KEY_FILE, APPLE_API_KEY_ID, APPLE_API_ISSUER_ID: Apple's check (notarization).
 * - GENOS_PROVISIONING_PROFILE: a Developer ID profile with Associated Domains. With it, genosai.dev
 *   links open the app, and a sign-in comes back over https (src/main/macReturn.ts).
 * - GENOS_SIGN_TEST=1: a certificate made for the update test, which Apple has never seen.
 */
const ENTITLEMENTS = "build/mac";

/** The app's own program, and its plain helper, which records the microphone and camera. */
const isApp = (path: string) => path.endsWith("/Genos.app");
const isPlainHelper = (path: string) => path.endsWith("/Genos Helper.app");

export const macSigning = (env: Record<string, string | undefined>) => {
    const identity = env.GENOS_SIGN_IDENTITY;
    if (!identity) return null;
    const test = env.GENOS_SIGN_TEST === "1";
    const profile = env.GENOS_PROVISIONING_PROFILE || undefined;
    // Written with "/": the same on every system that reads this file.
    const file = (name: string) => `${ENTITLEMENTS}/${name}.entitlements.plist`;
    const { APPLE_API_KEY_FILE: key, APPLE_API_KEY_ID: keyId, APPLE_API_ISSUER_ID: issuer } = env;

    return {
        osxSign: {
            identity,
            keychain: env.GENOS_KEYCHAIN,
            // Without this, a signature that fails is only a warning, and an unsigned app comes out.
            continueOnError: false,
            identityValidation: !test,
            provisioningProfile: profile,
            // Without this, any profile lying in the folder would be put into the app.
            preEmbedProvisioningProfile: !!profile,
            optionsForFile: (path: string) => {
                if (test) return { entitlements: file("test"), timestamp: "none" };
                if (isApp(path)) return { entitlements: file(profile ? "links" : "app") };
                if (isPlainHelper(path)) return { entitlements: file("app") };
                // The other helpers keep the defaults made for them.
                return {};
            },
        },
        osxNotarize:
            !test && key && keyId && issuer
                ? { appleApiKey: key, appleApiKeyId: keyId, appleApiIssuer: issuer }
                : undefined,
        extendInfo: {
            // An update to a lower version is refused. Without this, a newer build tried before
            // its release is published would be "updated" back to the published one.
            ElectronSquirrelPreventDowngrades: true,
            // A link of the site arrives as a web-browsing activity.
            ...(profile ? { NSUserActivityTypes: ["NSUserActivityTypeBrowsingWeb"] } : {}),
        },
    };
};
