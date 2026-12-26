#!/usr/bin/env bash
# Makes a signed apt repository from .deb files, so that an installed app gets new versions from
# the system's own updater. It writes a folder and publishes nothing.
#
# Usage: APT_SIGNING_KEY=<key id> apt-repo.sh <folder with the .deb files> <new output folder>
#
# The key is taken from the gpg keyring (GNUPGHOME); it has no passphrase prompt here. It never
# goes into this repository. Give it every version the repository is to keep.
set -euo pipefail

debs=$(realpath "$1")
out=$2
key=${APT_SIGNING_KEY:?Name the signing key in APT_SIGNING_KEY}

if [ -e "$out" ] && [ -n "$(ls -A "$out")" ]; then
    echo "$out is not empty." >&2
    exit 1
fi
shopt -s nullglob
files=("$debs"/*.deb)
if [ ${#files[@]} -eq 0 ]; then
    echo "No .deb files in $debs." >&2
    exit 1
fi

mkdir -p "$out/pool/main" "$out/dists/stable/main/binary-amd64"
cp "${files[@]}" "$out/pool/main/"
cd "$out"

apt-ftparchive packages pool >dists/stable/main/binary-amd64/Packages
listed=$(grep -c '^Package:' dists/stable/main/binary-amd64/Packages || true)
if [ "$listed" -ne ${#files[@]} ]; then
    echo "Only $listed of ${#files[@]} packages could be read." >&2
    exit 1
fi
gzip -9 -n -k dists/stable/main/binary-amd64/Packages
# Written outside first: it must not list itself.
release=$(mktemp)
apt-ftparchive \
    -o APT::FTPArchive::Release::Origin=Genos \
    -o APT::FTPArchive::Release::Label=Genos \
    -o APT::FTPArchive::Release::Suite=stable \
    -o APT::FTPArchive::Release::Codename=stable \
    -o APT::FTPArchive::Release::Architectures=amd64 \
    -o APT::FTPArchive::Release::Components=main \
    release dists/stable >"$release"
mv "$release" dists/stable/Release
chmod 644 dists/stable/Release

sign() { gpg --batch --yes --local-user "$key" --digest-algo SHA256 "$@"; }
sign --clearsign --output dists/stable/InRelease dists/stable/Release
sign --armor --detach-sign --output dists/stable/Release.gpg dists/stable/Release
# The public half, which a computer is given once to check the signatures.
gpg --batch --armor --export "$key" >genos-archive-keyring.asc
