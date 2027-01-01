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
    exec gosu libretranslate "$0" "$@"
fi
# The upstream service account has /nonexistent in /etc/passwd; gosu resets HOME.
export HOME=/home/libretranslate

engine_pid=""
app_pid=""
dictionary_pid=""
cleanup() {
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
export LT_UPDATE_MODELS=false LT_INSTALL_MODELS=false
if [[ "$LINGVA_TRANSLATION_PROVIDER" == libretranslate && -z "${LINGVA_LIBRETRANSLATE_URL:-}" && -z "${LT_LOAD_ONLY:-}" && "${LINGVA_OFFLINE:-0}" != 1 ]]; then
    if ! compgen -G "$model_dir/share/argos-translate/packages/*/metadata.json" >/dev/null; then
        echo "Set LT_LOAD_ONLY to provision LibreTranslate or supply an existing model volume." >&2
        exit 1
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
            export PYTHONPATH="/opt/lingva/scripts/engine:${PYTHONPATH:-}"
            export ARGOS_CHUNK_TYPE="${ARGOS_CHUNK_TYPE:-MINISBD}"
            # Existing volumes can contain only some models. The upstream boot
            # skips installation when any two packages are already installed.
            if [[ -n "${LT_LOAD_ONLY:-}" || "${LINGVA_OFFLINE:-0}" == 1 ]]; then
                /app/venv/bin/python /opt/lingva/scripts/prepare-libretranslate.py
            fi
            /app/scripts/entrypoint.sh &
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
            if [[ -n "${LT_LOAD_ONLY:-}" || "${LINGVA_OFFLINE:-0}" == 1 ]]; then
                curl --noproxy '*' -fsS --max-time 10 "$LINGVA_LIBRETRANSLATE_URL/languages" | /app/venv/bin/python /opt/lingva/scripts/prepare-libretranslate.py verify
            fi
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
if [[ "${LINGVA_DICTIONARY_MODE:-off}" == local && -n "${LINGVA_DICTIONARY_LANGUAGES:-}" ]]; then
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
node node_modules/next/dist/bin/next build
node node_modules/next/dist/bin/next start --port "${PORT:-3000}" &
app_pid=$!
if [[ -n "$engine_pid" ]]; then
    wait -n "$app_pid" "$engine_pid"
else
    wait "$app_pid"
fi
