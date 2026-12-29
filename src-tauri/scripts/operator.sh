#!/bin/bash
# All arguments after the action are validated by the native launcher as well.
set -euo pipefail
export PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C HOME=/home/eden
export XDG_RUNTIME_DIR=/run/user/1000 DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus
export DOCKER_HOST=unix:///run/eden-docker.sock NOCA_COSIGN_BIN=/usr/local/bin/cosign
unset DOCKER_CONTEXT
test "$(cat /etc/eden-carbon-id)" = "$1"
test "$(id -u)" = 1000
test -S /run/eden-docker.sock
test -S "$XDG_RUNTIME_DIR/bus"
cd "$HOME"
umask 077
mkdir -p .eden
image='ghcr.io/nvidia/noca@sha256:b72c5ddfa7b297011f1c03fcdd43031c3ace462cb6cf85ee9b65a001ecd6596f'
gateway_ready() {
    noca gateway status -o json | python3 -I -c 'import json,sys; v=json.load(sys.stdin); sys.exit(0 if v["status"]=="connected" and v["version"]=="0.1.4" and v["service_state"]=="running" and v["lifecycle"]=="running" else 1)'
}
agent_state() {
    noca sandbox status eden-carbon -o json | python3 -I -c 'import json,sys
doc=json.load(sys.stdin)
v=doc.get("sandbox",doc)
if not isinstance(v,dict) or v.get("name")!="eden-carbon" or v.get("agent")!="noca-agent" or v.get("openshell_version")!="v0.1.4":
    sys.exit(1)
print(v["state"])'
}
inactive_agent() {
    # A partially created agent can have an inventory entry but no usable
    # status record. Accept inactivity only for a gateway-only connection.
    # This never authorizes provisioning, resuming or marking an agent ready.
    local running
    running=$(docker ps --quiet) || return 1
    [[ -z $running ]] || return 1
    noca sandbox list -o json | python3 -I -c 'import json,sys
rows=json.load(sys.stdin)["sandboxes"]
if not isinstance(rows,list) or len(rows)!=1: sys.exit(1)
r=rows[0]
if r.get("name")!="eden-carbon" or r.get("state") not in ("stopped","error","failed"): sys.exit(1)
if "agent" in r and r["agent"]!="noca-agent": sys.exit(1)
if "openshell_version" in r and r["openshell_version"]!="v0.1.4": sys.exit(1)'
}
agent_ready() {
    docker image inspect "$image" >/dev/null
    [[ $(agent_state) == ready ]]
}
sandbox_transition() {
    [[ $1 == start || $1 == stop ]]
    local gateway
    gateway=$(noca gateway status -o json | python3 -I -c 'import json,sys,re; v=json.load(sys.stdin); sys.exit(1) if v["status"]!="connected" or v["server"]!="https://127.0.0.1:8080" or not re.fullmatch(r"noca-[0-9a-f]{12}",v["gateway"]) else print(v["gateway"])')
    "$HOME/.noca/openshell/v0.1.4/linux-amd64/openshell" --gateway "$gateway" --gateway-endpoint https://127.0.0.1:8080 --workspace default sandbox "$1" eden-carbon
}
resume_agent() {
    local state
    for _ in {1..30}; do
        state=$(agent_state)
        case "$state" in
            ready) agent_ready; return ;;
            stopped) sandbox_transition start ;;
            error|failed) echo EDEN_AGENT_ERROR >&2; return 1 ;;
        esac
        sleep 1
    done
    echo EDEN_AGENT_ERROR >&2
    return 1
}
suspend_agent() {
    local state
    state=$(agent_state) || return 1
    [[ $state != stopped ]] || return 0
    sandbox_transition stop || return 1
    for _ in {1..12}; do
        state=$(agent_state) || return 1
        [[ $state != stopped ]] || return 0
        sleep 1
    done
    return 1
}
router_ready() {
    noca router status -o json | python3 -I -c 'import json,sys; v=json.load(sys.stdin); sys.exit(0 if v["healthy"] and v["listen"]=="127.0.0.1:8090" and v["routes"]>=2 and v["providers"]>=1 else 1)'
}
case "$2" in
    gateway)
        systemctl --user show-environment >/dev/null
        test "$(docker info --format '{{.OSType}}')" = linux
        cosign version 2>&1 | grep 'v3.1.3' >/dev/null
        noca version | grep -F '0.0.2' >/dev/null
        backend=$(cat /etc/eden-backend)
        [[ $backend == secret-service || $backend == systemd ]]
        noca credentials configure --backend "$backend" >/dev/null
        noca credentials doctor >/dev/null
        # A cold WSL start can hit systemd's service retry limit before the
        # dedicated collection is unlocked. Reconcile only the NOCA unit.
        while read -r unit state rest; do
            if [[ $unit =~ ^noca-openshell-[0-9a-f]{12}\.service$ && $state == enabled ]]; then
                systemctl --user reset-failed "$unit" 2>/dev/null || true
                systemctl --user start "$unit"
            fi
        done < <(systemctl --user list-unit-files 'noca-openshell-*' --no-legend --no-pager)
        noca gateway start
        gateway_ready
        # A previous forced exit may have left the sandbox alive. Opening
        # the gateway, including on loan, must never request an agent start.
        if noca sandbox status eden-carbon >/dev/null 2>&1; then
            suspend_agent || inactive_agent || { echo EDEN_AGENT_ERROR >&2; exit 1; }
        fi
        echo EDEN_GATEWAY
        ;;
    resume)
        # A separate, session-bound user choice. Never create a sandbox or
        # fetch an image on this path. Fail if either local resource is gone.
        gateway_ready
        docker image inspect "$image" >/dev/null || { echo EDEN_LOCAL_AGENT_MISSING >&2; exit 1; }
        state=$(agent_state) || { echo EDEN_LOCAL_AGENT_MISSING >&2; exit 1; }
        [[ $state == stopped || $state == ready ]] || { echo EDEN_AGENT_ERROR >&2; exit 1; }
        trap 'suspend_agent || true' EXIT
        resume_agent
        trap - EXIT
        echo EDEN_LOCAL_AGENT_READY
        ;;
    agent)
        gateway_ready
        if ! noca sandbox status eden-carbon >/dev/null 2>&1; then
            noca sandbox create --name eden-carbon --agent-image "$image" --pull-policy missing
        fi
        resume_agent
        echo EDEN_AGENT
        ;;
    suspend)
        # Stop the sandbox before WSL. OpenShell persists its workspace. No
        # sandbox, image, target or project is deleted during shutdown.
        clean=1
        if gateway_ready && noca sandbox status eden-carbon >/dev/null 2>&1; then
            suspend_agent || { [[ ${3:-} == gateway ]] && inactive_agent; } || clean=0
        elif [[ ${3:-} == agent ]]; then
            clean=0
        fi
        # A temporary foreground router was already reaped by the bridge.
        if [[ ${4:-} != managed ]]; then noca router stop || clean=0; fi
        noca gateway stop || clean=0
        [[ $clean == 1 ]]
        echo EDEN_SUSPENDED
        ;;
    routes)
        [[ $3 =~ ^[0-9]{4,5}$ && $3 -ge 1024 && $3 -le 65535 && $3 != 8080 && $3 != 8090 ]]
        for model in "$4" "$5"; do [[ $model =~ ^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$ ]]; done
        origin="http://127.0.0.1:$3"
        if ! noca router provider create --name eden-local --type local --base-url "$origin" >/dev/null 2>&1; then
            noca router provider update eden-local --type local --base-url "$origin"
        fi
        route() {
            if ! noca router route add --alias "$1" --provider eden-local --model "$2" >/dev/null 2>&1; then
                noca router route update "$1" --provider eden-local --model "$2"
            fi
        }
        route noca/planning "$4"
        route noca/general "$5"
        noca router start
        router_ready
        noca router route list -o json | python3 -I -c 'import sys,json; routes={x["alias"]:x["model"] for x in json.load(sys.stdin)["routes"] if x["provider"]=="eden-local" and x["capability"]=="chat"}; sys.exit(0 if [routes.get("noca/planning"),routes.get("noca/general")]==sys.argv[1:] else 1)' "$4" "$5"
        echo EDEN_ROUTES
        ;;
    check)
        docker info --format '{{.OSType}}'
        noca credentials doctor
        gateway_ready
        agent_ready
        noca router probe eden-carbon | grep -F 'OK: sandbox -> host-local router -> probe response received' >/dev/null
        router_ready
        echo EDEN_PROBE
        ;;
    models)
        [[ $3 =~ ^[0-9]{4,5}$ && $3 -ge 1024 && $3 -le 65535 && $3 != 8080 && $3 != 8090 ]]
        curl --noproxy '*' -fsS --max-time 10 --max-filesize 1048576 "http://127.0.0.1:$3/v1/models" |
        python3 -I -c 'import json,sys; ids={x.get("id") for x in json.load(sys.stdin)["data"]}; sys.exit(0 if set(sys.argv[1:]) <= ids else 1)' "$4" "$5"
        echo EDEN_MODELS
        ;;
    *) exit 44 ;;
esac
