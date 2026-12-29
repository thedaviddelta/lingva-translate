import { createConnection } from "net";
import { getPronunciationAudio as fallback } from "lingva-local/dist/server";

import { speechExcerpt } from "./speechExcerpt";

function piper(lang: string, text: string, slow: boolean): Promise<number[] | null> {
    return new Promise(resolve => {
        const socket = createConnection("/tmp/lingva-piper.sock");
        const chunks: Buffer[] = [];
        let size = 0;
        const cancel = () => { socket.destroy(); resolve(null); };
        socket.setTimeout(12000, cancel);
        socket.on("error", cancel);
        socket.on("connect", () => socket.write(JSON.stringify({ lang, text, slow }) + "\n"));
        socket.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > 512 * 1024) return cancel();
            chunks.push(chunk);
        });
        socket.on("end", () => resolve(size > 128 ? Array.from(Buffer.concat(chunks)) : null));
    });
}

export const getPronunciationAudio: typeof fallback = async (lang, text, slow = false) => {
    const mode = process.env.LINGVA_AUDIO_MODE ||
        (process.env.LINGVA_ENABLE_LEGACY_AUDIO === "true" ? "legacy" : "local");
    if (mode === "local" && process.env.LINGVA_PIPER === "1" && ["fr", "en", "de", "es", "it", "pt", "zh", "ja", "ko"].includes(lang)) {
        const excerpt = speechExcerpt(text);
        if (!excerpt) return null;
        const audio = await piper(lang, excerpt, slow).catch(() => null);
        if (audio) return audio;
    }
    return fallback(lang, text, slow);
};
