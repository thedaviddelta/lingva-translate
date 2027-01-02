# Offer local POST translation with a separate LibreTranslate image

The default deployment uses Google. The local profile adds POST /api/text, local speech and dictionary data. Use the home page to avoid putting the source in a URL. Legacy share links still include the query. Do not send sensitive data to public instances.

Build with `docker build -f Dockerfile.local -t lingva-local .` and run with `docker run --rm -p 127.0.0.1:3000:3000 -v lingva-data:/home/libretranslate/.local -e LINGVA_TRANSLATION_PROVIDER=libretranslate -e LT_LOAD_ONLY=en,fr lingva-local`. Omit both environment options to use Google without downloading Argos models. Set LINGVA_DICTIONARY_LANGUAGES=en,fr separately for local dictionaries.

The local integration is adapted from [Thana-Teros](https://github.com/Thana-Teros/lingva-translate/tree/723cc3d). The pinned package described in vendor/README.md is installed as lingva-local alongside upstream lingva-scraper 1.1.0. The Google path uses the upstream transport and reads translated sentences from the same RPC as information requests, pending [scraper PR 6](https://github.com/thedaviddelta/lingva-scraper/pull/6). This unofficial format may change. REST and GraphQL remain available.
