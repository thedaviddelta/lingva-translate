# Local workspace

Create a private `.env` file with `LINGVA_ADMIN_TOKEN` (generate its value with `openssl rand -hex 32`). Use HTTPS for remote administration. Settings affect everyone on the instance.

Run `docker compose -p lingva -f compose.local.yml up -d --build` and open http://127.0.0.1:3000. The named `data` volume stores settings and models at `/home/libretranslate/.local`. Keep the same project name. Back up and migrate existing mounts first. Avoid `down -v`, which deletes volumes.

Provision resources before offline startup. Check model and voice licenses. Remote services receive submitted passages. LibreTranslate may pivot through English. NLLB supports direct translation for supported pairs.

The default limit is 20 MiB per document, book or audio file. Text passages go to the server. EPUB progress lasts only while the tab stays open. Lingva keeps no translation history or persistent IndexedDB passage cache.

On Linux, `bash scripts/compose-auto.sh` selects a deployment profile. On the Intel test host OpenVINO improved Whisper Turbo. Argos, NLLB and Piper use CPU on that host. CUDA and ROCm still need physical GPU validation.


## Intel Whisper

Keep the matching CTranslate2 model for fallback. Provision the optional OpenVINO INT8 files separately. For Turbo use `OpenVINO/whisper-large-v3-turbo-int8-ov` in `share/openvino-turbo`. Selection is local with no automatic download. Initial GPU loading can be slower.
## Click a word to look it up

In Translate text, click a word in either panel to open one dictionary card below both panels. The lookup direction follows the selected panel. This uses local Wiktionary data extracted by Kaikki without another translation request. Coverage varies by entry.

For inflections and reverse translations on an existing installation, reinstall both languages in Settings → Dictionaries. Older indexes remain readable. Startup does not download dictionaries.
