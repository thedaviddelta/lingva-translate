import { useEffect, useRef, useState } from "react";

export async function post(url: string, body: BodyInit, type: string, signal: AbortSignal) {
    // A long book or document may legitimately take hours. Limit each request.
    const request = new AbortController();
    const cancel = () => request.abort();
    signal.throwIfAborted();
    signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, url === "/api/transcribe" || url.startsWith("/api/transcribe?") ? 190000 : 130000);
    try {
        const response = await fetch(url, { method: "POST", cache: "no-store", body, signal: request.signal, headers: { "Content-Type": type } });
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
    const [progress, setProgress] = useState<number>();
    const active = useRef<AbortController>();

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
            pairJob.current = undefined;
            active.current = undefined;
            setBusy("");
        }
    }
    return { active, error, busy, setBusy, progress, setProgress, run };
}
