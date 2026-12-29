import type { NextApiRequest, NextApiResponse } from "next";
import { execFile } from "child_process";
import path from "path";
import { installedModels } from "../../utils/installedModels";

export const config = { api: { bodyParser: false } };
let busy = false;

export default async function transcribe(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).end();
    if (req.headers["content-type"] !== "application/octet-stream") return res.status(415).end();
    const id = req.query?.model ?? "tiny";
    const language = req.query?.language ?? "auto";
    if (typeof id !== "string" || !["tiny", "base", "small", "turbo"].includes(id)
        || typeof language !== "string" || !["auto", "fr", "en"].includes(language))
        return res.status(400).json({ error: "Invalid model or language." });
    const model = installedModels()[id];
    if (!model) return res.status(503).json({ error: "No local Whisper model is configured." });
    if (busy) return res.status(429).json({ error: "A transcription is in progress. Try again shortly." });
    busy = true;
    try {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > 16 * 1024 * 1024) return res.status(413).json({ error: "Audio files must be 16 MiB or smaller." });
            chunks.push(chunk);
        }
        const data = Buffer.concat(chunks);
        const magic = data.toString("latin1", 0, 4);
        if (!(data.length >= 4 && data.readUInt32BE(0) === 0x1a45dfa3) && !["RIFF", "fLaC", "OggS"].includes(magic) && data.toString("latin1", 4, 8) !== "ftyp"
            && !magic.startsWith("ID3") && !(data[0] === 255 && (data[1] & 224) === 224))
            return res.status(400).json({ error: "Unrecognized audio format." });
        const text = await new Promise<string>((resolve, reject) => {
            const child = execFile(process.env.LINGVA_WHISPER_PYTHON || "python3",
                [path.join(process.cwd(), "scripts", "transcribe.py"), model, language],
                { timeout: 180000, windowsHide: true, env: { ...process.env, HF_HUB_OFFLINE: "1", PYTHONUTF8: "1" } },
                (error, stdout) => error ? reject(error) : resolve(stdout.trim()));
            const stop = () => { if (!res.writableEnded) child.kill(); };
            res.once("close", stop);
            child.once("close", () => res.removeListener("close", stop));
            child.stdin?.on("error", () => {}).end(data);
        });
        if (!text) return res.status(422).json({ error: "No speech detected." });
        return res.json({ text });
    } catch {
        return res.status(422).json({ error: "Check the Whisper model and audio file. Audio must be five minutes or shorter." });
    } finally {
        busy = false;
    }
}
