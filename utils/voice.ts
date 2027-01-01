import { speakerFor } from "./speakers";

export type VoiceOptions = {
    model: string;
    mic: string;
    punctuation: boolean;
};

export const defaults: VoiceOptions = {
    model: "turbo", mic: "", punctuation: true
};

export function punctuate(text: string, enabled: boolean) {
    if (!enabled) return text.replace(/[ \t]*[,;:!?….]+(?=\s|$)/g, "").trim();
    return text.split("\n").map(line => {
        const value = line.trim();
        if (!value) return "";
        return value[0].toLocaleUpperCase() + value.slice(1) + (/[.!?…»”"]$/.test(value) ? "" : ".");
    }).join("\n");
}


export function preferredModel(models: string[]) {
    return ["turbo", "small", "base", "tiny", "tinyasr"].find(id => models.includes(id)) || "tiny";
}

// Keep the complete text across the pronunciation API's 200-character requests.
export function* speechChunks(value: string) {
    let rest = value.trim();
    while (rest) {
        const part = rest.slice(0, 200);
        const boundary = Math.max(part.lastIndexOf(". "), part.lastIndexOf("? "), part.lastIndexOf("! "));
        const space = part.lastIndexOf(" ");
        const end = rest.length <= 200 ? part.length : boundary >= 60 ? boundary + 1 :
            space > 0 ? space : /[\uD800-\uDBFF]$/.test(part) ? 199 : 200;
        yield rest.slice(0, end);
        rest = rest.slice(end).trimStart();
    }
}

export async function fullSpeech(text: string, lang: string, signal: AbortSignal,
    onPart?: (part: Blob) => void, speaker = speakerFor(lang)) {
    const parts: Blob[] = [];
    const chunks = speechChunks(text);
    for (let next = chunks.next(); !next.done; next = chunks.next()) {
        signal.throwIfAborted();
        const response = await fetch("/api/speech", {
            method: "POST", signal, headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lang, text: next.value, speaker })
        });
        if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "audio/mpeg")
            throw new Error("Speech unavailable");
        const part = await response.blob();
        signal.throwIfAborted();
        parts.push(part);
        onPart?.(part);
    }
    signal.throwIfAborted();
    return new Blob(parts, { type: "audio/mpeg" });
}

// Convert only on explicit export. Piper and eSpeak both produce mono speech.
export function monoWav(samples: Float32Array, rate: number) {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const label = (offset: number, value: string) => {
        for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
    };
    label(0, "RIFF");
    view.setUint32(4, buffer.byteLength - 8, true);
    label(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    label(36, "data");
    view.setUint32(40, samples.length * 2, true);
    samples.forEach((v, i) => view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, v)) * 32767), true));
    return new Blob([buffer], { type: "audio/wav" });
}

export async function asWav(blob: Blob) {
    const ctx = new OfflineAudioContext(1, 1, 22050);
    const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
    return monoWav(buffer.getChannelData(0), buffer.sampleRate);
}

// Keep the session clock across segment boundaries, including the final silence.
export function dictationClock(minutes = 5) {
    let lastVoice: number | undefined;
    let frames = 0;
    let segmentFrames = 0;
    let previewAt = 0;
    return (ms: number, loud: boolean, live: boolean, autoStop: boolean) => {
        if (loud) {
            if (!segmentFrames) previewAt = ms;
            lastVoice = ms;
            frames++;
            segmentFrames++;
        }
        if (lastVoice === undefined || frames < 2) return;
        const silence = ms - lastVoice;
        if (autoStop && silence > 5000) return "stop";
        if (!live || !segmentFrames) return;
        if (silence >= 500 && ms < minutes * 60000 - 5000) {
            segmentFrames = 0;
            return "segment";
        }
        if (silence < 500 && ms - previewAt >= 2000) {
            previewAt = ms;
            return "preview";
        }
    };
}

// Playback runs independently of synthesis. Keep the original MP3 parts for export.
export async function progressiveSpeech(text: string, lang: string, signal: AbortSignal,
    start: (audio: HTMLAudioElement) => void) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    signal.throwIfAborted();
    signal.addEventListener("abort", stop, { once: true });
    let playback = Promise.resolve();
    function play(part: Blob) {
        return new Promise<void>((resolve, reject) => {
            controller.signal.throwIfAborted();
            const url = URL.createObjectURL(part);
            const audio = new Audio(url);
            function finish(error?: unknown) {
                controller.signal.removeEventListener("abort", cancel);
                audio.onended = audio.onerror = null;
                audio.pause();
                URL.revokeObjectURL(url);
                if (error) reject(error);
                else resolve();
            }
            const cancel = () => finish(new DOMException("Aborted", "AbortError"));
            controller.signal.addEventListener("abort", cancel, { once: true });
            audio.onended = () => finish();
            audio.onerror = () => finish(Error("Playback failed"));
            start(audio);
            audio.play().catch(finish);
        });
    }
    try {
        const clip = await fullSpeech(text, lang, controller.signal, part => {
            playback = playback.then(() => play(part));
            playback.catch(stop);
        });
        await playback;
        return clip;
    } finally {
        signal.removeEventListener("abort", stop);
        stop();
    }
}
