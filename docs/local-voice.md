# Add optional Whisper transcription and microphone dictation

Build Dockerfile.local with --build-arg WITH_WHISPER=1. Mount a provisioned faster-whisper tiny model directory read-only at /models/whisper and set LINGVA_WHISPER_MODEL=/models/whisper. Open Transcribe audio to import audio or dictate from localhost or HTTPS. Audio goes to this server. Keep it private and limit uploads at the reverse proxy. Live previews and the five-second silence stop are optional. The default audio limit is 20 MiB. Use synthetic input for repeatable tests.
