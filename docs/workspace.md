# Local workspace

Run `docker compose -f compose.local.yml up -d --build` from the repository root and open http://127.0.0.1:8092. Check mounts first. The named lingva-local-data volume persists resources. Sibling directories whisper, models and piper supply audio models, nllb holds downloads and bench-nllb is an optional cache.

Generate LINGVA_ADMIN_TOKEN with `openssl rand -hex 32` and supply it on the server only. Restrict management to trusted administrators and use HTTPS for remote access. Installations affect all users. Provision resources before setting LINGVA_OFFLINE=1. This startup flag does not restrict outbound traffic.

LibreTranslate may pivot through English. Install and select an NLLB version for direct translation of supported pairs. Check each model and voice license before use. Remote providers receive the submitted text.

LINGVA_DOCUMENT_MIB defaults to 20. The browser also needs memory to unpack and rebuild archives. Text segments go to the server. Optional book recovery stores translated passages in IndexedDB with a 24-hour expiry. Avoid enabling recovery on shared devices.
