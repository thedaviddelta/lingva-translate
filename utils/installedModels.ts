import { existsSync } from "fs";
import path from "path";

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
    return models;
}
