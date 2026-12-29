#!/usr/bin/env python3
"""Repair incomplete Argos model volumes before LibreTranslate starts."""
import json
import os
import sys

from argostranslate import package
from libretranslate.language import iso2model
from minisbd import download_models


def normalized(code):
    return iso2model({"zh_HANT": "zt", "zh-Hant": "zt", "zh-Hans": "zh"}.get(code, code))


def selection():
    raw = os.environ.get("LT_LOAD_ONLY", "").strip()
    limited = bool(raw and raw.lower() != "all")
    required = {normalized(code.strip()) for code in raw.split(",") if code.strip()} if limited else {"en", "fr"}
    required.add("en")
    for variable in ("NEXT_PUBLIC_DEFAULT_SOURCE_LANG", "NEXT_PUBLIC_DEFAULT_TARGET_LANG"):
        code = os.environ.get(variable, "").strip()
        if code and code != "auto":
            required.add(normalized(code))
    return required, limited


def pair(model):
    return (getattr(model, "from_code", None), getattr(model, "to_code", None))


def installed_models():
    return {pair(model): model for model in package.get_installed_packages() if all(pair(model))}


def check_required(required, pairs):
    codes = {code for pair_codes in pairs for code in pair_codes}
    missing = required - codes
    if missing or len(codes) < 2:
        raise RuntimeError("Required translation models unavailable: " + ", ".join(sorted(missing or required)))
    if "fr" in required and not {("en", "fr"), ("fr", "en")} <= set(pairs):
        raise RuntimeError("French to English and English to French models are both required")


def prepare():
    required, limited = selection()
    installed = installed_models()
    if os.environ.get("LINGVA_OFFLINE") == "1":
        check_required(required, installed)
        return
    try:
        package.update_package_index()
        available = [model for model in package.get_available_packages() if all(pair(model))]
    except Exception as error:
        print(f"Could not refresh the Argos model index: {error}", flush=True)
        check_required(required, installed)
        print("Using existing translation models", flush=True)
        return

    known = {code for model in available for code in pair(model)} | {code for pair_codes in installed for code in pair_codes}
    unknown = required - known
    if unknown:
        raise RuntimeError("Unknown or unavailable configured languages: " + ", ".join(sorted(unknown)))
    if limited:
        available = [model for model in available if set(pair(model)) <= required]

    # Install the configured core pairs first, especially the French-English
    # pair. Missing optional downloads must not stop the rest of the index.
    def priority(model):
        codes = set(pair(model))
        return (0 if codes == {"en", "fr"} else 1 if codes <= required else 2 if "en" in codes else 3, pair(model))

    failures = []
    changed = False
    for model in sorted(available, key=priority):
        direction = pair(model)
        if direction in installed:
            continue
        try:
            print(f"Installing missing translation model {direction[0]} -> {direction[1]}", flush=True)
            model.install()
            changed = True
        except Exception as error:
            failures.append(direction)
            print(f"Model {direction[0]} -> {direction[1]} failed: {error}", flush=True)

    installed = installed_models()
    check_required(required, installed)
    if limited and any(set(direction) <= required for direction in failures):
        raise RuntimeError("Some requested language models failed to install")
    if changed:
        try:
            download_models(sorted({code for direction in installed for code in direction}), print)
        except Exception as error:
            print(f"Sentence segmentation model download failed: {error}", flush=True)
    if failures:
        print(f"{len(failures)} optional model downloads failed; missing models will be retried on next startup", flush=True)
    print("Installed translation models: " + ", ".join(sorted({code for direction in installed for code in direction})), flush=True)


def verify():
    required, _ = selection()
    languages = {normalized(entry["code"]): {normalized(code) for code in entry.get("targets", [])} for entry in json.load(sys.stdin)}
    missing = required - languages.keys()
    if missing or len(languages) < 2:
        raise RuntimeError("LibreTranslate did not load the required languages: " + ", ".join(sorted(missing or required)))
    if "fr" in required and ("fr" not in languages.get("en", set()) or "en" not in languages.get("fr", set())):
        raise RuntimeError("LibreTranslate did not load both French-English translation directions")
    print("LibreTranslate ready with languages: " + ", ".join(sorted(languages)), flush=True)


if __name__ == "__main__":
    try:
        if len(sys.argv) > 1 and sys.argv[1] == "verify":
            verify()
        else:
            prepare()
    except Exception as error:
        print(f"LibreTranslate model readiness check failed: {error}", file=sys.stderr, flush=True)
        sys.exit(1)
