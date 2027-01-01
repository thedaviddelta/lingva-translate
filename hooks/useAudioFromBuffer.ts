import { useState, useEffect, useRef } from "react";

declare global {
    interface Window {
        webkitAudioContext: typeof AudioContext
    }
}

const useAudioFromBuffer = (bufferArray?: number[]) => {
    const audioCtxRef = useRef<AudioContext | null>(null);
    const [audioSource, setAudioSource] = useState<AudioBufferSourceNode | null>(null);
    const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);

    useEffect(() => {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx)
            return;
        audioCtxRef.current = new AudioCtx();
        return () => {
            audioCtxRef.current?.close();
        }
    }, []);

    useEffect(() => {
        let active = true;
        setAudioBuffer(null);
        if (bufferArray) {
            audioCtxRef.current?.decodeAudioData(new Uint8Array(bufferArray).buffer)
                .then(buffer => { if (active) setAudioBuffer(buffer); })
                .catch(() => { if (active) setAudioBuffer(null); });
        }
        return () => { active = false; };
    }, [bufferArray]);

    const onAudioClick = async () => {
        if (!audioCtxRef.current)
            return;

        if (!audioSource) {
            if (!audioBuffer) return;
            // Resume during the user gesture to satisfy browser autoplay policy.
            if (audioCtxRef.current.state === "suspended") await audioCtxRef.current.resume();
            const source = audioCtxRef.current.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(audioCtxRef.current.destination);
            source.start();
            source.onended = () => {
                setAudioSource(null);
            }
            setAudioSource(source);
            return;
        }
        audioSource.stop();
        audioSource.disconnect(audioCtxRef.current.destination);
        setAudioSource(null);
    };

    return {
        audioExists: !!audioBuffer,
        isAudioPlaying: !!audioSource,
        onAudioClick
    };
}

export default useAudioFromBuffer;
