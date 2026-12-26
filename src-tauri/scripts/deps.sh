#!/bin/bash
set -euo pipefail
export PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C DEBIAN_FRONTEND=noninteractive
test "$(cat /etc/eden-carbon-id)" = "$1"
test "$(id -u)" = 0
test "$(ps -p 1 -o comm=)" = systemd
! mountpoint -q /mnt/c || exit 39
test ! -e /proc/sys/fs/binfmt_misc/WSLInterop || grep -q '^enabled=false' /etc/wsl.conf
# Keep the daemon and socket in this Linux distribution. Never select the host Docker context.
install -d /etc/systemd/system/docker.socket.d
cat > /etc/systemd/system/docker.socket.d/eden.conf <<'EOF'
[Socket]
ListenStream=
ListenStream=/run/eden-docker.sock
EOF
if ! test -f /var/lib/eden-deps-1; then
    dpkg --configure -a
    apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update
    packages=(docker.io dbus-user-session ca-certificates curl tar coreutils gzip lsof python3 procps systemd)
    if apt-cache show docker-cli 2>/dev/null | grep '^Package: docker-cli$' >/dev/null; then packages+=(docker-cli); fi
    apt-get -o Acquire::Retries=3 install -y --no-install-recommends "${packages[@]}"
    if ! systemd-creds --help | grep -q -- '--user'; then
        apt-get -o Acquire::Retries=3 install -y --no-install-recommends gnome-keyring libsecret-tools
    fi
    command -v docker dockerd systemd-creds sha256sum curl lsof
    touch /var/lib/eden-deps-1
fi
systemctl daemon-reload
usermod -aG docker eden
loginctl enable-linger eden
systemctl enable --now containerd docker.socket docker.service
systemctl start user@1000.service
test -S /run/eden-docker.sock
test -S /run/user/1000/bus
test "$(readlink -f "/proc/$(systemctl show -p MainPID --value docker.service)/exe")" = "$(readlink -f "$(command -v dockerd)")"
# WSL's account may have no interactive login. Unlock only its dedicated Linux collection.
if systemd-creds --help | grep -q -- '--user'; then
    echo systemd >/etc/eden-backend
else
    umask 077
    key=/var/lib/eden-keyring.cred
    if ! test -f "$key"; then
        systemd-creds setup
        head -c 36 /dev/urandom | base64 -w0 | systemd-creds encrypt --with-key=host --name=eden-keyring.cred - "$key"
    fi
    as_eden=(runuser -u eden -- env HOME=/home/eden XDG_RUNTIME_DIR=/run/user/1000 DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus GNOME_KEYRING_CONTROL=/run/user/1000/keyring)
    locked=(busctl --user get-property org.freedesktop.secrets /org/freedesktop/secrets/aliases/default org.freedesktop.Secret.Collection Locked)
    # Ubuntu starts a locked service on socket activation. On a headless boot pass the
    # credential to the daemon at process creation, before D-Bus activates a second one.
    if ! "${as_eden[@]}" busctl --user status org.freedesktop.secrets >/dev/null 2>&1 ||
        [[ $("${as_eden[@]}" "${locked[@]}" 2>/dev/null || true) != "b false" ]]; then
        "${as_eden[@]}" systemctl --user stop gnome-keyring-daemon.socket gnome-keyring-daemon.service
        systemd-creds decrypt --name=eden-keyring.cred "$key" - |
            "${as_eden[@]}" gnome-keyring-daemon --daemonize --unlock --components=secrets --control-directory=/run/user/1000/keyring >/dev/null
        if ! "${as_eden[@]}" "${locked[@]}" >/dev/null 2>&1; then
            "${as_eden[@]}" busctl --user call org.freedesktop.secrets /org/freedesktop/secrets org.freedesktop.Secret.Service SetAlias so default /org/freedesktop/secrets/collection/login
        fi
    fi
    [[ $("${as_eden[@]}" "${locked[@]}") == "b false" ]] || { echo credential_locked >&2; exit 45; }
    printf '%s\n' secret-service >/etc/eden-backend
    chmod 644 /etc/eden-backend
fi
echo EDEN_DEPS
