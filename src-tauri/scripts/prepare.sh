#!/bin/bash
# Runs only on the first bootstrap of the imported, identity-checked WSL distribution.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
test "$(id -u)" = 0
[[ $1 =~ ^[0-9a-f]{32}$ ]]
. /etc/os-release
test "$ID" = ubuntu && test "$VERSION_ID" = 24.04
if test -f /etc/eden-carbon-id; then
    test "$(cat /etc/eden-carbon-id)" = "$1"
else
    ! id eden >/dev/null 2>&1 || exit 29
    ! getent passwd 1000 >/dev/null || exit 29
    printf '%s\n' "$1" > /etc/eden-carbon-id
fi
if ! id eden >/dev/null 2>&1; then
    useradd -u 1000 -m -s /bin/bash eden
fi
test "$(id -u eden)" = 1000
cat >/etc/wsl.conf <<'WSL'
[boot]
systemd=true
[automount]
enabled=false
mountFsTab=false
[interop]
enabled=false
appendWindowsPath=false
[user]
default=eden
WSL
# Avoid enabling any outbound service before explicit setup.
systemctl mask apt-daily.timer apt-daily-upgrade.timer >/dev/null 2>&1
sync
echo EDEN_PREPARED
