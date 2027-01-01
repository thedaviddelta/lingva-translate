#!/bin/bash
set -euo pipefail

# Docker volumes may be provisioned with root ownership by the host. Prepare only
# the dedicated model directory, then run both services as the unprivileged user.
model_dir=/home/libretranslate/.local
export LINGVA_DICTIONARY_DIR="${LINGVA_DICTIONARY_DIR:-$model_dir/share/lingva-dictionaries}"
if [[ "$(id -u)" == 0 ]]; then
    if [[ "$LINGVA_TRANSLATION_PROVIDER" == libretranslate && -z "${LINGVA_LIBRETRANSLATE_URL:-}" ]] || [[ "${LINGVA_DICTIONARY_MODE:-off}" == local ]]; then
        if ! mkdir -p "$model_dir" || ! find "$model_dir" -xdev \( ! -uid 1032 -o ! -gid 1032 \) -exec chown -h 1032:1032 '{}' +; then
            echo "Cannot initialize the LibreTranslate model volume at $model_dir (required UID/GID 1032:1032)." >&2
            exit 1
        fi
    fi
    for device in /dev/dri/renderD* /dev/kfd /dev/nvidia[0-9]* /dev/nvidiactl /dev/nvidia-uvm; do
        [[ -c "$device" ]] || continue
        render_gid=$(stat -c %g "$device")
        [[ "$render_gid" != 0 ]] || continue
        getent group "$render_gid" >/dev/null || groupadd -g "$render_gid" "lingva-render-$render_gid"
        usermod -aG "$render_gid" libretranslate
    done
    if [[ "${LINGVA_NLLB:-0}" == 1 ]]; then
        if [[ ! -e /models/nllb ]]; then
            mkdir -p /models
            gosu libretranslate mkdir -p "$model_dir/share/nllb"
            ln -s "$model_dir/share/nllb" /models/nllb
        fi
        mkdir -p /models/nllb
        if ! gosu libretranslate test -w /models/nllb; then
            chown 1032:1032 /models/nllb || echo "NLLB directory is read-only" >&2
        fi
    fi
    exec gosu libretranslate "$0" "$@"
fi
# The upstream service account has /nonexistent in /etc/passwd; gosu resets HOME.
export HOME=/home/libretranslate
export LINGVA_MANAGED=1
# Read only numeric settings as the service account. Never evaluate file contents.
if [[ -f "$model_dir/server.json" ]]; then
    settings=$(node -e '
        const values = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
        for (const [k,v] of Object.entries(values))
            if (Number.isSafeInteger(v)) console.log(k+"="+v);
    ' "$model_dir/server.json")
    while IFS="=" read -r name value; do
        case "$name" in
            LINGVA_ENABLE_GOOGLE_SCRAPER|LINGVA_NLLB|LINGVA_PIPER|LINGVA_OPENVINO|LINGVA_DOCUMENT_MIB|LINGVA_AUDIO_MIB|LINGVA_AUDIO_MINUTES|LT_CHAR_LIMIT|ARGOS_INTRA_THREADS|LINGVA_SBD_THREADS|LINGVA_BUILD_CPUS)
                [[ "$value" =~ ^-?[0-9]+$ ]] && export "$name=$value" ;;
        esac
    done <<< "$settings"
fi

# Preserve the original settings key across upgrades for all GPU backends.
export LINGVA_OPENVINO="${LINGVA_OPENVINO:-1}"
if [[ "$LINGVA_OPENVINO" == 0 ]]; then
    export CUDA_VISIBLE_DEVICES="" HIP_VISIBLE_DEVICES="" ROCR_VISIBLE_DEVICES=""
else
    # Probe in a child before exposing an alternative runtime to any worker.
    if [[ -c /dev/kfd && -d /opt/hip ]]; then
        hip_libs="/opt/rocm/lib:/opt/rocm/lib/llvm/lib:${LD_LIBRARY_PATH:-}"
        if LD_LIBRARY_PATH="$hip_libs" PYTHONPATH=/opt/hip /app/venv/bin/python -c 'import ctranslate2 as c; raise SystemExit(not c.get_cuda_device_count())'; then
            export LD_LIBRARY_PATH="$hip_libs" PYTHONPATH=/opt/hip LINGVA_CT_BACKEND=ROCm
        else
            echo "ROCm unavailable, using CPU" >&2
        fi
    elif [[ -c /dev/nvidiactl && -d /opt/cuda ]]; then
        for lib in /opt/cuda/nvidia/*/lib; do export LD_LIBRARY_PATH="$lib:${LD_LIBRARY_PATH:-}"; done
        if PYTHONPATH=/opt/cuda /app/venv/bin/python -c 'import ctranslate2 as c, onnxruntime as ort; raise SystemExit(not (c.get_cuda_device_count() and "CUDAExecutionProvider" in ort.get_available_providers()))'; then
            export LINGVA_PIPER_PATH=/opt/cuda
        fi
    fi
fi
translation_path="${PYTHONPATH:-}"
nllb_pid=""
engine_pid=""
app_pid=""
dictionary_pid=""
speech_pid=""
cleanup() {
    if [[ -n "$nllb_pid" ]]; then kill "$nllb_pid" 2>/dev/null || true; fi
    if [[ -n "$speech_pid" ]]; then kill "$speech_pid" 2>/dev/null || true; fi
    if [[ -n "$app_pid" ]]; then kill "$app_pid" 2>/dev/null || true; fi
    if [[ -n "$engine_pid" ]]; then kill "$engine_pid" 2>/dev/null || true; fi
    if [[ -n "$dictionary_pid" ]]; then kill "$dictionary_pid" 2>/dev/null || true; fi
    wait || true
}
trap cleanup EXIT
trap 'exit 143' TERM INT

export NEXT_PUBLIC_SITE_DOMAIN="${site_domain:-${NEXT_PUBLIC_SITE_DOMAIN:-}}"
export NEXT_PUBLIC_FORCE_DEFAULT_THEME="${force_default_theme:-${NEXT_PUBLIC_FORCE_DEFAULT_THEME:-}}"
export NEXT_PUBLIC_DEFAULT_SOURCE_LANG="${default_source_lang:-${NEXT_PUBLIC_DEFAULT_SOURCE_LANG:-}}"
export NEXT_PUBLIC_DEFAULT_TARGET_LANG="${default_target_lang:-${NEXT_PUBLIC_DEFAULT_TARGET_LANG:-}}"

# Public routes and the UI follow the configured default. The scraper library
# also uses its provider setting for the optional Argos client.
export LINGVA_DEFAULT_ENGINE="${LINGVA_TRANSLATION_PROVIDER:-google-scraper}"
case "$LINGVA_DEFAULT_ENGINE" in
    google-scraper|libretranslate|google-cloud) ;;
    *) echo "Unknown translation provider" >&2; exit 1 ;;
esac
export LINGVA_TRANSLATION_PROVIDER="$LINGVA_DEFAULT_ENGINE"
export LT_UPDATE_MODELS=false LT_INSTALL_MODELS=false
rm -f /tmp/lingva-engine.pid
if [[ "${LINGVA_OFFLINE:-0}" == 1 ]]; then
    export LINGVA_AUDIO_MODE=local LINGVA_ENABLE_LEGACY_AUDIO=false HF_HUB_OFFLINE=1
fi
if [[ "$LINGVA_DEFAULT_ENGINE" != google-cloud ]]; then
    if [[ -n "${LINGVA_LIBRETRANSLATE_URL:-}" ]]; then
        export LINGVA_TRANSLATION_PROVIDER=libretranslate
    else
        if [[ -n "${LT_LOAD_ONLY:-}" && "${LINGVA_OFFLINE:-0}" != 1 ]]; then
            /app/venv/bin/python /opt/lingva/scripts/prepare-libretranslate.py
        fi
        if compgen -G "$model_dir/share/argos-translate/packages/*/metadata.json" >/dev/null; then
            export LINGVA_TRANSLATION_PROVIDER=libretranslate
        else
            if [[ "$LINGVA_DEFAULT_ENGINE" == libretranslate ]]; then
                echo "LibreTranslate selected without installed models or a remote URL." >&2
                exit 1
            fi
            # No implicit download and no redirection of local requests to Google.
            export LINGVA_TRANSLATION_PROVIDER=google-scraper
            echo "No Argos model installed. LibreTranslate is optional."
        fi
    fi
fi
case "$LINGVA_TRANSLATION_PROVIDER" in
    libretranslate)
        if [[ -z "${LINGVA_LIBRETRANSLATE_URL:-}" ]]; then
            if ! mkdir -p "$model_dir/share" "$model_dir/cache" || [[ ! -w "$model_dir/share" || ! -w "$model_dir/cache" ]]; then
                echo "LibreTranslate model volume is not writable by UID $(id -u). Check volume permissions at $model_dir." >&2
                exit 1
            fi
            # Use a private loopback address; only the Lingva port is publicly served.
            export LT_HOST=127.0.0.2 LT_PORT=5000 LT_THREADS="${LT_THREADS:-1}"
            export LINGVA_LIBRETRANSLATE_URL="http://127.0.0.2:5000"
            export NO_PROXY="${NO_PROXY:+$NO_PROXY,}127.0.0.2,127.0.0.1,localhost"
            export ARGOS_CHUNK_TYPE="${ARGOS_CHUNK_TYPE:-MINISBD}"
            # Existing volumes can contain only some models. The upstream boot
            # skips installation when any two packages are already installed.
            # Keep the startup selection for provisioning, load optional installed pairs too.
            # Docker preserves /tmp across restarts but assigns a fresh PID namespace.
            rm -f /tmp/lingva-engine.pid
            export GUNICORN_CMD_ARGS="--pid /tmp/lingva-engine.pid"
            LT_LOAD_ONLY="" PYTHONPATH="/opt/lingva/scripts/engine:/opt/lingva/scripts${translation_path:+:$translation_path}" /app/scripts/entrypoint.sh &
            engine_pid=$!
            echo "Waiting for installed LibreTranslate models..."
            deadline=$((SECONDS + ${LIBRETRANSLATE_STARTUP_TIMEOUT:-3600}))
            until curl --noproxy '*' -fsS --max-time 3 "$LINGVA_LIBRETRANSLATE_URL/languages" >/dev/null 2>&1; do
                if ! kill -0 "$engine_pid" 2>/dev/null || (( SECONDS >= deadline )); then
                    echo "Local LibreTranslate failed to become ready" >&2
                    exit 1
                fi
                sleep 5
            done
        fi
        ;;
    google-cloud)
        if [[ -z "${LINGVA_GOOGLE_API_KEY:-}" ]]; then
            echo "Google Cloud Translation requires LINGVA_GOOGLE_API_KEY" >&2
            exit 1
        fi
        ;;
    google-scraper) ;;
    *) echo "Unknown LINGVA_TRANSLATION_PROVIDER" >&2; exit 1 ;;
esac

# Compatibility endpoints have no selector. External requests require explicit opt-in.
export LINGVA_DEFAULT_ENGINE="${LINGVA_COMPAT_ENGINE:-libretranslate}"
export LINGVA_ENABLE_GOOGLE_SCRAPER="${LINGVA_ENABLE_GOOGLE_SCRAPER:-1}"
cd /opt/lingva
if [[ "${LINGVA_DICTIONARY_MODE:-off}" == local && -n "${LINGVA_DICTIONARY_LANGUAGES:-}" && "${LINGVA_OFFLINE:-0}" != 1 ]]; then
    python3 node_modules/lingva-local/scripts/dictionary.py install "$LINGVA_DICTIONARY_DIR" "$LINGVA_DICTIONARY_LANGUAGES" &
    dictionary_pid=$!
fi
# Docker recreates this writable layer on image or environment changes.
# Only reuse a completed build on restart of the same container.
build_limits="12.1.6:${LINGVA_AUDIO_MIB:-}:${LINGVA_AUDIO_MINUTES:-5}:${LINGVA_DOCUMENT_MIB:-20}:${LT_CHAR_LIMIT:--1}"
if [[ ! -s .next/BUILD_ID || "$(cat .next/lingva-ready 2>/dev/null || true)" != "$build_limits" || "${LINGVA_FORCE_BUILD:-0}" == 1 ]]; then
    rm -f .next/lingva-ready
    node node_modules/next/dist/bin/next build
    echo "$build_limits" > .next/lingva-ready
fi
if [[ "${LINGVA_PIPER:-0}" == 1 && -d /opt/piper ]]; then
    PYTHONPATH="/opt/piper:/opt/piper-languages${LINGVA_PIPER_PATH:+:$LINGVA_PIPER_PATH}" /app/venv/bin/python scripts/speech_control.py &
    speech_pid=$!
fi
if [[ "${LINGVA_NLLB:-0}" == 1 ]]; then
    PYTHONPATH="$translation_path" /app/venv/bin/python scripts/nllb.py &
    nllb_pid=$!
else
    export LINGVA_NLLB=0
fi
node node_modules/next/dist/bin/next start --port "${PORT:-3000}" &
app_pid=$!
if [[ -n "$engine_pid" ]]; then
    wait -n "$app_pid" "$engine_pid"
else
    wait "$app_pid"
fi
