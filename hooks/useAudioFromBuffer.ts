import { useVoiceRevision } from "./useVoiceRevision";
import { fullSpeech, asWav, progressiveSpeech } from "@utils/voice";
import { download } from "@hooks/useFileJob";
import { useState, useEffect, useRef } from "react";

declare global {
    interface Window {
        webkitAudioContext: typeof AudioContext
    }
}

const useAudioFromBuffer = (bufferArray?: number[], lang?: string, value = "") => {
    const revision = useVoiceRevision(lang);
    const player = useRef<HTMLAudioElement>();
    const clip = useRef<Blob>();
    const request = useRef<AbortController>();
    const [state, setState] = useState<"idle" | "loading" | "playing" | "failed">("idle");
    const [rate, setRate] = useState(1);
    useEffect(() => {
        setState("idle");
        return () => {
            request.current?.abort();
            if (player.current) {
                player.current.onended = null;
                player.current.pause();
                URL.revokeObjectURL(player.current.src);
                player.current = undefined;
            }
            clip.current = undefined;
        };
    }, [bufferArray, lang, value, revision]);

    async function playOrSave(format?: "mp3" | "wav") {
        if (state === "loading" || state === "playing") {
            request.current?.abort();
            player.current?.pause();
            if (player.current) URL.revokeObjectURL(player.current.src);
            player.current = undefined;
            setState("idle");
            return;
        }
        const controller = new AbortController();
        request.current = controller;
        const { signal } = controller;
        setState("loading");
        try {
            if (!format && !bufferArray?.length && !clip.current) {
                clip.current = await progressiveSpeech(value, lang!, signal, audio => {
                    player.current = audio;
                    audio.playbackRate = rate;
                    setState("playing");
                });
                player.current = undefined;
                if (!signal.aborted) setState("idle");
                return;
            }
            const blob = clip.current || (bufferArray?.length ?
                new Blob([new Uint8Array(bufferArray)], { type: "audio/mpeg" }) :
                await fullSpeech(value, lang!, signal));
            signal.throwIfAborted();
            clip.current = blob;
            if (format) {
                const file = format === "wav" ? await asWav(blob) : blob;
                signal.throwIfAborted();
                download("lingva-" + (lang || "audio") + "." + format, file);
                setState("idle");
                return;
            }
            const audio = player.current ||= new Audio(URL.createObjectURL(blob));
            audio.playbackRate = rate;
            audio.currentTime = 0;
            audio.onended = () => setState("idle");
            await audio.play();
            if (!signal.aborted) setState("playing");
        } catch {
            if (!signal.aborted) setState("failed");
        }
    }

    return {
        audioExists: !!bufferArray?.length || !!(lang && value.trim()),
        isAudioPlaying: state === "playing" || state === "loading",
        failed: state === "failed", rate,
        setRate: (speed: number) => {
            if (player.current) player.current.playbackRate = speed;
            setRate(speed);
        },
        playOrSave
    };
};

export default useAudioFromBuffer;
