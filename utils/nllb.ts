import type { NextApiResponse } from "next";
import { nllbVersions } from "./nllbVersions";
import codes from "./nllbLanguages.json";

const endpoint = "http://127.0.0.1:5078/";

export async function nllbAvailable() {
    if (process.env.LINGVA_NLLB !== "1") return [];
    const job = new AbortController();
    const timer = setTimeout(() => job.abort(), 2000);
    try {
        const response = await fetch(endpoint, { signal: job.signal, redirect: "error" });
        if (!response.ok) return [];
        const { languages, versions } = await response.json();
        if (languages !== Object.keys(codes).length || !Array.isArray(versions)) return [];
        return nllbVersions.filter(entry => versions.includes(entry.version));
    } catch { return []; } finally { clearTimeout(timer); }
}

export async function nllbResponse(res: NextApiResponse, source: string, target: string, text: string, engine: string) {
    const version = nllbVersions.find(entry => entry.engine === engine)?.version;
    if (!version) return res.status(400).json({ error: "Version NLLB inconnue." });
    if (process.env.LINGVA_NLLB !== "1") return res.status(503).json({ error: "NLLB désactivé." });
    if ((source !== "auto" && !Object.hasOwnProperty.call(codes, source)) || !Object.hasOwnProperty.call(codes, target))
        return res.status(400).json({ error: "Langues indisponibles pour NLLB." });
    const job = new AbortController();
    const cancel = () => job.abort();
    const timer = setTimeout(cancel, 115000);
    res.once("close", cancel);
    try {
        const response = await fetch(endpoint, { method: "POST", redirect: "error", signal: job.signal,
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, source, target, version }) });
        if (!response.ok) throw Error();
        return res.json(await response.json());
    } catch {
        return res.status(502).json({ error: "NLLB indisponible ou passage trop long. Précisez la langue source ou découpez le texte." });
    } finally {
        clearTimeout(timer);
        res.removeListener("close", cancel);
    }
}
