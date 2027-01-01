import { existsSync } from "fs";
import path from "path";
import { asrPacks } from "./asrPacks";

export function tinyPacks() {
    const dir = process.env.LINGVA_TINYASR_MODELS || "/home/libretranslate/.local/share/lingva-whisper/tinyasr";
    return asrPacks.filter(pack => existsSync(path.join(dir, pack + ".tzf.gz")));
}

export function installedModels(): Record<string, string> {
    const models: Record<string, string> = {};
    const root = process.env.LINGVA_WHISPER_MODELS;
    const initial = process.env.LINGVA_WHISPER_MODEL;
    for (const id of ["tiny", "base", "small", "turbo"]) {
        const managed = path.join("/home/libretranslate/.local/share/lingva-whisper", id);
        const dir = existsSync(managed) ? managed : id === "tiny" ? initial : root && path.join(root, id);
        if (dir && ["model.bin", "tokenizer.json", "config.json"].every(f => existsSync(path.join(dir, f))))
            models[id] = dir;
    }
    const dir = process.env.LINGVA_TINYASR_MODELS || "/home/libretranslate/.local/share/lingva-whisper/tinyasr";
    if (existsSync(process.env.LINGVA_TINYASR_LIB || "/usr/local/lib/libtinyasr.so") &&
        ["tinylid.bin.gz", "silero_vad.onnx.gz"].every(f => existsSync(path.join(dir, f))) &&
        tinyPacks().length)
        models.tinyasr = "tinyasr:" + dir;
    return models;
}
