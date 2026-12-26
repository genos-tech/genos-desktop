#!/usr/bin/env bash
# A certificate of its own for the update test, on a CI runner only: Squirrel.Mac installs an
# update only when it is signed like the running app, and an ad-hoc signature never is. The
# certificate is made here, lives in a keychain of this run, and Apple has never seen it.
set -euo pipefail
: "${RUNNER_TEMP:?On a CI runner only: this changes what the computer trusts}"

dir="$RUNNER_TEMP/test-identity"
mkdir -p "$dir"
cat > "$dir/openssl.cnf" <<'CONF'
[req]
distinguished_name = name
x509_extensions = sign
prompt = no
[name]
CN = Genos update test
[sign]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
CONF
# The system's own openssl: its PKCS#12 file is one that `security import` can read.
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 2 -config "$dir/openssl.cnf" \
    -keyout "$dir/key.pem" -out "$dir/cert.pem"
/usr/bin/openssl pkcs12 -export -inkey "$dir/key.pem" -in "$dir/cert.pem" \
    -out "$dir/identity.p12" -passout pass:test

keychain="$dir/test.keychain-db"
security create-keychain -p test "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p test "$keychain"
security import "$dir/identity.p12" -k "$keychain" -P test -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple: -s -k test "$keychain" > /dev/null
security list-keychains -d user -s "$keychain" $(security list-keychains -d user | tr -d '"')
sudo security add-trusted-cert -d -r trustRoot -p codeSign -k /Library/Keychains/System.keychain "$dir/cert.pem"

identity=$(security find-identity -v -p codesigning "$keychain" | awk '/Genos update test/ { print $2; exit }')
[[ -n "$identity" ]] || { echo "::error::The test certificate is not usable"; exit 1; }
{
    echo "GENOS_SIGN_IDENTITY=$identity"
    echo "GENOS_KEYCHAIN=$keychain"
    echo "GENOS_SIGN_TEST=1"
} >> "$GITHUB_ENV"
