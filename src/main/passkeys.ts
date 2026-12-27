/**
 * Passkeys of genosai.dev on a Mac (MIP-4077). The page asks the browser engine as on any site, and
 * the engine hands the request to Apple's own sheet (`app.configureWebAuthn`): Touch ID, the
 * passkeys in iCloud Keychain, and other password managers.
 *
 * No other site's passkey can be asked for: the engine lets a page name its own site only, and macOS
 * takes only the site in the app's `webcredentials` entitlement, which only a build signed with a
 * provisioning profile has. Everywhere else a request would find no sheet, so the page is not told
 * that there is one, and offers no passkeys.
 */
export const canUsePasskeys = (on: {
    platform: string;
    isPackaged: boolean;
    /** The build is signed with a provisioning profile. */
    hasProfile: boolean;
    /** As macOS says it, like "15.7.1". */
    systemVersion: string;
}): boolean =>
    on.platform === "darwin" &&
    on.isPackaged &&
    on.hasProfile &&
    // The first with the sheet for apps.
    Number.parseInt(on.systemVersion, 10) >= 13;
