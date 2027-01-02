#!/bin/bash
# Run from a Linux Docker host with the repository checkout.
set -euo pipefail
cd "$(dirname "$0")/.."
backend=cpu
if [[ -c /dev/nvidiactl ]] && command -v nvidia-smi >/dev/null &&
   nvidia-smi -L 2>/dev/null | grep '^GPU ' >/dev/null &&
   docker info --format '{{json .Runtimes}}' | grep -q '"nvidia"'; then
    backend=nvidia
elif [[ -c /dev/kfd && -d /dev/dri && -e /opt/rocm/lib/libamdhip64.so.7 &&
        -e /opt/rocm/lib/libhipblas.so.3 && -e /opt/rocm/lib/libhiprand.so.1 ]]; then
    backend=amd
elif [[ -c /dev/dri/renderD128 && $(cat /sys/class/drm/renderD128/device/vendor 2>/dev/null || true) == 0x8086 ]]; then
    backend=intel
fi
echo "Lingva Docker: $backend" >&2
args=(-p "${COMPOSE_PROJECT_NAME:-lingva}" -f compose.local.yml)
if [[ "$backend" != cpu ]]; then args+=(-f "compose.$backend.yml"); fi
if [[ $# == 0 ]]; then
    case "$backend" in
        amd|nvidia|intel) docker compose "${args[@]}" build lingva ;;
        *) docker compose "${args[@]}" build lingva ;;
    esac
    set -- up -d
fi
exec docker compose "${args[@]}" "$@"
