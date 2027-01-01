import { AUDIO_MINUTES } from "@utils/limits";
import { schedule } from "@utils/scheduler";
import { useEffect, useRef, useState } from "react";

export function post(url: string, body: BodyInit, type: string, signal: AbortSignal, priority = 2, progress?: (percent: number) => void) {
    const work = () => send(url, body, type, signal, progress);
    return url === "/api/local" ? schedule(priority, signal, work) : work();
}

async function send(url: string, body: BodyInit, type: string, signal: AbortSignal, progress?: (percent: number) => void) {
    // A long book or document may legitimately take hours. Limit each request.
    const request = new AbortController();
    const cancel = () => request.abort();
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, url === "/api/transcribe" || url.startsWith("/api/transcribe?") ? AUDIO_MINUTES * 36000 + 10000 : url === "/api/local" || url.startsWith("/api/image?") ? 240000 : 130000);
    try {
        const response = await fetch(url, { method: "POST", cache: "no-store", body, signal: request.signal, headers: { "Content-Type": type } });
        if (response.body && response.headers.get("content-type")?.startsWith("application/x-ndjson")) {
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let pending = "";
            for (;;) {
                const { done, value } = await reader.read();
                pending += decoder.decode(value, { stream: !done });
                if (done) break;
                let end;
                while ((end = pending.indexOf("\n")) >= 0) {
                    progress?.(JSON.parse(pending.slice(0, end)).percent);
                    pending = pending.slice(end + 1);
                }
            }
            const result = JSON.parse(pending);
            if (result.error) throw Error(result.error);
            return result;
        }
        const data = await response.json().catch(() => null);
        if (!response.ok || !data) throw new Error(data?.error || "Le serveur ne répond pas.");
        return data;
    } catch (error) {
        if (request.signal.aborted && !signal.aborted) throw new Error("Délai de réponse du serveur dépassé.");
        throw error;
    } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
    }
}

export function download(name: string, content: Blob | string) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(typeof content === "string" ?
        new Blob([content], { type: "text/plain;charset=utf-8" }) : content);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function useFileJob(pair: string) {
    const [error, setError] = useState("");
    const [busy, setBusy] = useState("");
    const [progress, updateProgress] = useState<number>();
    const [eta, setEta] = useState<number>();
    const started = useRef(0);
    const first = useRef<number>();
    function setProgress(percent?: number) {
        updateProgress(percent);
        if (percent === undefined) {
            first.current = undefined;
            setEta(undefined);
            return;
        }
        if (first.current === undefined) {
            first.current = percent;
            started.current = Date.now();
        }
        const elapsed = (Date.now() - started.current) / 1000;
        const delta = percent - first.current;
        setEta(elapsed > 2 && delta > 0 && percent < 100 ?
            Math.ceil(elapsed * (100 - percent) / delta) : undefined);
    }
    const active = useRef<AbortController>();
    const gate = useRef<{ wait: Promise<void>, resume: () => void }>();
    const [paused, setPaused] = useState(false);
    function togglePause() {
        if (gate.current) {
            gate.current.resume();
            gate.current = undefined;
        } else {
            let resume!: () => void;
            const wait = new Promise<void>(resolve => { resume = resolve; });
            gate.current = { wait, resume };
        }
        setPaused(!!gate.current);
    }
    async function checkpoint(signal: AbortSignal) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        if (gate.current) {
            const { wait, resume } = gate.current;
            signal.addEventListener("abort", resume, { once: true });
            await wait;
            signal.removeEventListener("abort", resume);
        }
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    }

    // Reading the source does not depend on the engine or language pair.
    const pairJob = useRef<AbortController>();
    useEffect(() => () => pairJob.current?.abort(), [pair]);
    useEffect(() => () => active.current?.abort(), []);

    async function run(label: string, action: (signal: AbortSignal) => Promise<void>, dependsOnPair = true) {
        const job = new AbortController();
        pairJob.current = dependsOnPair ? job : undefined;
        active.current = job;
        setBusy(label);
        setError("");
        setProgress(undefined);
        try {
            await action(job.signal);
        } catch (e) {
            setError(job.signal.aborted ? "Traitement annulé ou délai dépassé." :
                e instanceof Error ? e.message : "Traitement impossible.");
        } finally {
            gate.current?.resume();
            gate.current = undefined;
            setPaused(false);
            pairJob.current = undefined;
            active.current = undefined;
            setBusy("");
        }
    }
    return { active, error, busy, paused, togglePause, checkpoint, setBusy, eta, progress, setProgress, run };
}
