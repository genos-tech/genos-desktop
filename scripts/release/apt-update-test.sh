#!/usr/bin/env bash
# Proves that apt-repo.sh makes a repository that updates the installed app, and that apt refuses
# one signed with another key. Run on a computer that is thrown away: it installs packages and
# adds a source to apt. Needs sudo, apt-utils and gpg.
#
# Usage: apt-update-test.sh <the .deb of the current build>
set -euo pipefail

deb=$(realpath "$1")
here=$(dirname "$(realpath "$0")")
work=$(mktemp -d)
# apt reads the repository as a user of its own.
chmod 755 "$work"
export GNUPGHOME="$work/gpg"
mkdir -m 700 "$GNUPGHOME"
package=dev.genosai.desktop
list=/etc/apt/sources.list.d/genos-update-test.sources
trap 'sudo rm -f "$list"; rm -rf "$work"' EXIT

installed() { dpkg-query -W -f '${Version}' "$package"; }
# Only this repository is read; a signature apt cannot check is an error, not a warning.
apt_update() {
    sudo apt-get update -o Dir::Etc::sourcelist="$list" -o Dir::Etc::sourceparts=- \
        -o APT::Get::List-Cleanup=0 -o APT::Update::Error-Mode=any
}
new_key() {
    gpg --batch --quiet --passphrase '' --quick-generate-key "$1" ed25519 sign 1d
    gpg --batch --with-colons --list-secret-keys "$1" | awk -F: '/^fpr/ { print $10; exit }'
}

sudo apt-get install -qq -y "$deb"
before=$(installed)
next="$before.1"

# The same package under a higher version number: what is tried here is apt, not the app.
mkdir "$work/debs"
dpkg-deb -R "$deb" "$work/unpacked"
sed -i "s/^Version: .*/Version: $next/" "$work/unpacked/DEBIAN/control"
dpkg-deb --root-owner-group -Zgzip -z1 -b "$work/unpacked" "$work/debs/$package-next.deb" >/dev/null

right=$(new_key 'Genos update test')
other=$(new_key 'Somebody else')
APT_SIGNING_KEY=$right "$here/apt-repo.sh" "$work/debs" "$work/repo"
cp "$work/repo/genos-archive-keyring.asc" "$work/trusted.asc"
chmod 644 "$work/trusted.asc"
sudo tee "$list" >/dev/null <<EOF
Types: deb
URIs: file://$work/repo
Suites: stable
Components: main
Signed-By: $work/trusted.asc
EOF

APT_SIGNING_KEY=$other "$here/apt-repo.sh" "$work/debs" "$work/forged"
mv "$work/repo" "$work/good"
cp -r "$work/forged" "$work/repo"
if apt_update; then
    echo "apt took a repository signed with another key." >&2
    exit 1
fi

rm -rf "$work/repo"
mv "$work/good" "$work/repo"
apt_update
sudo apt-get install -qq -y --only-upgrade "$package"
if [ "$(installed)" != "$next" ]; then
    echo "Expected $next, installed is $(installed)." >&2
    exit 1
fi
echo "apt updated $package from $before to $next."
