# Optional Google translation

Set LINGVA_ENABLE_GOOGLE_SCRAPER=1 on the application server and restart it to offer Google Translate. This option applies to the optional local workspace only. The original Google deployment is independent. No separate scraper container or Google Cloud key is required.

Use the engine menu to select Google or switch back to a local engine. Changing the selection does not send any text. For files and books, extracted text is sent in segments. For transcripts only the text goes through this translation provider. Google receives the selected content in the POST body. Review logging before enabling this option.

Requests require explicit confirmation. With this engine selected, test cancellation first, then confirm with public sample text. Check that a refusal or rate limit is reported without retrying on another engine. Select LibreTranslate again to continue locally.

The mobile HTML endpoint returned HTTP 429 during testing. The scraper's existing information request (Endpoint.INFO, MkEWBc) already carries translated sentences. We read them directly and preserve the spacing flags and line breaks. There is no request to the mobile page. A 403 or 429 stops processing immediately. An unreadable response fails with 502 instead of returning partial text. This unofficial response format may change.
