#!/bin/bash
set -euo pipefail
export PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
test "$(cat /etc/eden-carbon-id)" = "$1"
test "$(id -u)" = 0
[[ $3 =~ ^[a-f0-9]{64}$ ]]
umask 077
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cat >"$tmp/file"
echo "$3  $tmp/file" | sha256sum -c -
case "$2" in
    noca)
        tar -xzf "$tmp/file" --no-same-owner --no-same-permissions -C "$tmp" noca LICENSE NOTICE THIRD-PARTY.txt THIRD_PARTY_NOTICES.md
        install -m 755 "$tmp/noca" /usr/local/bin/noca
        install -d /usr/local/share/doc/noca
        install -m 644 "$tmp"/{LICENSE,NOTICE,THIRD-PARTY.txt,THIRD_PARTY_NOTICES.md} /usr/local/share/doc/noca/
        ;;
    cosign)
        install -m 755 "$tmp/file" /usr/local/bin/cosign
        ;;
    *) exit 40 ;;
esac
echo EDEN_COPY
