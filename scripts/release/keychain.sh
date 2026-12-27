#!/usr/bin/env bash
# Puts the signing certificate into a keychain of its own on a CI runner, and tells the next steps
# how to sign (GitHub's $GITHUB_ENV). Without the values it says so and leaves the build unsigned.
# Nothing is written into the repository, and no value is printed.
set -euo pipefail

if [[ -z "${MACOS_CERTIFICATE_P12:-}" || -z "${MACOS_CERTIFICATE_PASSWORD:-}" ]]; then
    echo "::warning title=Unsigned build::MACOS_CERTIFICATE_P12 and MACOS_CERTIFICATE_PASSWORD are not set. The app is signed ad hoc only: macOS warns when it is opened, and it cannot update itself."
    exit 0
fi

umask 077
keychain="$RUNNER_TEMP/genos-signing.keychain-db"
password=$(openssl rand -hex 24)
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$password" "$keychain"
echo "GENOS_KEYCHAIN=$keychain" >> "$GITHUB_ENV"

certificate="$RUNNER_TEMP/certificate.p12"
printf '%s' "$MACOS_CERTIFICATE_P12" | base64 --decode > "$certificate"
security import "$certificate" -k "$keychain" -P "$MACOS_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
rm -f "$certificate"
security set-key-partition-list -S apple-tool:,apple: -s -k "$password" "$keychain" > /dev/null
# The search list keeps the runner's own keychains, after this one.
security list-keychains -d user -s "$keychain" $(security list-keychains -d user | tr -d '"')

identity=$(security find-identity -v -p codesigning "$keychain" |
    awk '/"Developer ID Application:/ { print $2; exit }')
if [[ -z "$identity" ]]; then
    echo "::error::The certificate is not a valid Developer ID Application certificate with its key."
    exit 1
fi
echo "GENOS_SIGN_IDENTITY=$identity" >> "$GITHUB_ENV"

if [[ -n "${MACOS_PROVISIONING_PROFILE:-}" ]]; then
    profile="$RUNNER_TEMP/genos.provisionprofile"
    printf '%s' "$MACOS_PROVISIONING_PROFILE" | base64 --decode > "$profile"
    echo "GENOS_PROVISIONING_PROFILE=$profile" >> "$GITHUB_ENV"
else
    echo "::notice title=No provisioning profile::genosai.dev links do not open this app, and a sign-in returns through the app's own address form."
fi

if [[ -z "${APPLE_API_KEY_P8:-}" || -z "${APPLE_API_KEY_ID:-}" || -z "${APPLE_API_ISSUER_ID:-}" ]]; then
    echo "::warning title=Not notarized::APPLE_API_KEY_P8, APPLE_API_KEY_ID and APPLE_API_ISSUER_ID are not all set. The app is signed but Apple has not checked it: macOS warns, and no release can be drafted."
    exit 0
fi
key="$RUNNER_TEMP/apple-api-key.p8"
printf '%s\n' "$APPLE_API_KEY_P8" > "$key"
{
    echo "APPLE_API_KEY_FILE=$key"
    echo "APPLE_API_KEY_ID=$APPLE_API_KEY_ID"
    echo "APPLE_API_ISSUER_ID=$APPLE_API_ISSUER_ID"
    echo "GENOS_NOTARIZED=1"
    # Only a build that Apple has checked looks for updates.
    echo "GENOS_UPDATE_FEED=https://genosai.dev/desktop"
} >> "$GITHUB_ENV"
