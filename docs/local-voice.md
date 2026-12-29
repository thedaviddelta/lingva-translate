# Add optional Whisper transcription and microphone dictation

Build Dockerfile.local with --build-arg WITH_WHISPER=1. Mount a provisioned faster-whisper tiny model directory read-only at /models/whisper and set LINGVA_WHISPER_MODEL=/models/whisper. Open Transcribe audio to import audio or dictate from localhost or HTTPS. Audio goes to this server. Keep it private and limit uploads at the reverse proxy. Live previews and the five-second silence stop are optional. The default audio limit is 20 MiB. Use synthetic input for repeatable tests.


## Intel Whisper

Keep the matching CTranslate2 model for fallback. Provision the optional OpenVINO INT8 files separately. For tiny, base and small, use `OpenVINO/whisper-<name>-int8-ov` in `share/openvino-<name>` under the data volume. For Turbo use `OpenVINO/whisper-large-v3-turbo-int8-ov` in `share/openvino-turbo`. Selection is local with no automatic download. Initial GPU loading can be slower.
