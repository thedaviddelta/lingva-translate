# Add optional Whisper transcription and microphone dictation

Build Dockerfile.local with --build-arg WITH_WHISPER=1. Mount the Turbo CTranslate2 directory at /models/extra/turbo and set LINGVA_WHISPER_MODELS=/models/extra. Open Transcribe audio to import audio or dictate from localhost or HTTPS. Audio goes to this server. Keep it private and limit uploads at the reverse proxy. Live previews and the five-second silence stop are optional. The default audio limit is 20 MiB. Use synthetic input for repeatable tests.
