# Offline startup check

Provision both Argos directions and the dictionaries first. Set `LINGVA_OFFLINE=1`, disable external engines and manual downloads, then restart without network access using the same volume. Verify that translating “house” into French returns “maison”. Repeat on an empty test volume and expect startup to fail without downloading models. The screenshot shows the integrated interface.
