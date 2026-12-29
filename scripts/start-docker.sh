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
    if [[ "${LINGVA_OPENVINO:-0}" == 1 && -c /dev/dri/renderD128 ]]; then
        render_gid=$(stat -c %g /dev/dri/renderD128)
        getent group "$render_gid" >/dev/null || groupadd -g "$render_gid" lingva-render
        usermod -aG "$render_gid" libretranslate
    fi
    if [[ "${LINGVA_NLLB:-0}" == 1 ]]; then
        mkdir -p /models/nllb
        if ! gosu libretranslate test -w /models/nllb; then
            chown 1032:1032 /models/nllb || echo "NLLB directory is read-only" >&2
        fi
    fi
    exec gosu libretranslate "$0" "$@"
fi
# The upstream service account has /nonexistent in /etc/passwd; gosu resets HOME.
export HOME=/home/libretranslate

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

if [[ "${LINGVA_OFFLINE:-0}" == 1 ]]; then
    if [[ "$LINGVA_TRANSLATION_PROVIDER" != libretranslate || -n "${LINGVA_LIBRETRANSLATE_URL:-}" ]]; then
        echo "Offline mode requires the bundled LibreTranslate service." >&2
        exit 1
    fi
    export LINGVA_AUDIO_MODE=local LINGVA_ENABLE_LEGACY_AUDIO=false HF_HUB_OFFLINE=1
    export LT_UPDATE_MODELS=false LT_INSTALL_MODELS=false
    if [[ "${LINGVA_DICTIONARY_MODE:-off}" != local ]]; then export LINGVA_DICTIONARY_MODE=off; fi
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
            /app/venv/bin/python /opt/lingva/scripts/prepare-libretranslate.py
            # Keep the startup selection for provisioning, load optional installed pairs too.
            export GUNICORN_CMD_ARGS="--pid /tmp/lingva-engine.pid"
            LT_LOAD_ONLY="" PYTHONPATH="/opt/lingva/scripts/engine:${PYTHONPATH:-}" /app/scripts/entrypoint.sh &
            engine_pid=$!
            echo "Waiting for local LibreTranslate (initial model downloads can take time)..."
            deadline=$((SECONDS + ${LIBRETRANSLATE_STARTUP_TIMEOUT:-3600}))
            until curl --noproxy '*' -fsS --max-time 3 "$LINGVA_LIBRETRANSLATE_URL/languages" >/dev/null 2>&1; do
                if ! kill -0 "$engine_pid" 2>/dev/null || (( SECONDS >= deadline )); then
                    echo "Local LibreTranslate failed to become ready" >&2
                    exit 1
                fi
                sleep 5
            done
            curl --noproxy '*' -fsS --max-time 10 "$LINGVA_LIBRETRANSLATE_URL/languages" | /app/venv/bin/python /opt/lingva/scripts/prepare-libretranslate.py verify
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

cd /opt/lingva
if [[ "${LINGVA_DICTIONARY_MODE:-off}" == local ]]; then
    if [[ "${LINGVA_OFFLINE:-0}" == 1 ]]; then
        IFS=, read -ra editions <<< "${LINGVA_DICTIONARY_LANGUAGES:-en,fr}"
        for code in "${editions[@]}"; do
            if [[ ! -s "$LINGVA_DICTIONARY_DIR/$code.sqlite3" ]]; then
                echo "Missing offline dictionary: $code" >&2
                exit 1
            fi
        done
    else
        python3 node_modules/lingva-local/scripts/dictionary.py install "$LINGVA_DICTIONARY_DIR" "${LINGVA_DICTIONARY_LANGUAGES:-en,fr}" &
        dictionary_pid=$!
    fi
fi
# Docker recreates this writable layer on image or environment changes.
# Only reuse a completed build on restart of the same container.
if [[ ! -s .next/BUILD_ID || ! -f .next/lingva-ready || "${LINGVA_FORCE_BUILD:-0}" == 1 ]]; then
    rm -f .next/lingva-ready
    node node_modules/next/dist/bin/next build
    touch .next/lingva-ready
fi
if [[ "${LINGVA_PIPER:-0}" == 1 && -d /opt/piper ]]; then
    PYTHONPATH="/opt/piper:/opt/piper-languages" /app/venv/bin/python scripts/speech.py &
    speech_pid=$!
fi
if [[ "${LINGVA_NLLB:-0}" == 1 ]]; then
    /app/venv/bin/python scripts/nllb.py &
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
