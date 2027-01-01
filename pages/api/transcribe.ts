import { switches } from "@utils/featureSettings";
import { AUDIO_MIB, AUDIO_MINUTES } from "@utils/limits";
import type { NextApiRequest, NextApiResponse } from "next";
import { reserveSpeech, finishSpeech, enqueueSpeech } from "@utils/whisperWorker";
import { installedModels } from "../../utils/installedModels";

export const config = { api: { bodyParser: false } };


export default async function transcribe(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (!switches().audio) return res.status(403).json({ error: "Fonction désactivée." });
    if (req.method !== "POST") return res.status(405).end();
    if (req.headers["content-type"] !== "application/octet-stream") return res.status(415).end();
    const id = req.query?.model ?? "tiny";
    const language = req.query?.language ?? "auto";
    if (typeof id !== "string" || !["tiny", "base", "small", "turbo", "tinyasr"].includes(id)
        || typeof language !== "string" || !["auto", "fr", "en", "it", "es", "de", "pt", "ja", "ko", "zh"].includes(language))
        return res.status(400).json({ error: "Modèle ou langue invalide." });
    const model = installedModels()[id];
    if (!model) return res.status(503).json({ error: "Modèle vocal local non configuré." });
    if (!reserveSpeech()) return res.status(429).json({ error: "Transcription en cours. Réessayez dans un instant." });
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    const stream = req.query?.progress === "1";
    const update = (percent: number) => {
        if (!stream || controller.signal.aborted) return;
        if (!res.headersSent) res.setHeader("Content-Type", "application/x-ndjson");
        res.write(JSON.stringify({ percent }) + "\n");
    };
    try {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > AUDIO_MIB * 1048576) return res.status(413).json({ error: "Audio limité à " + AUDIO_MIB + " Mio." });
            chunks.push(chunk);
        }
        const data = Buffer.concat(chunks);
        const magic = data.toString("latin1", 0, 4);
        if (!(data.length >= 4 && data.readUInt32BE(0) === 0x1a45dfa3) && !["RIFF", "fLaC", "OggS"].includes(magic) && data.toString("latin1", 4, 8) !== "ftyp"
            && !magic.startsWith("ID3") && !(data[0] === 255 && (data[1] & 224) === 224))
            return res.status(400).json({ error: "Format audio non reconnu." });
        const output = await enqueueSpeech(model, language, data, controller.signal, update);
        const transcript = JSON.parse(output);
        if (!transcript) throw Error();
        if (res.headersSent) return res.end(JSON.stringify(transcript.text ? transcript : { error: "Aucune parole détectée." }));
        if (!transcript.text) return res.status(422).json({ error: "Aucune parole détectée." });
        return res.json(transcript);
    } catch {
        if (res.headersSent) return res.end(JSON.stringify({ error: "Transcription interrompue. Vérifiez la durée du fichier." }));
        return res.status(422).json({ error: "Vérifiez le modèle et le fichier audio (" + AUDIO_MINUTES + " minutes maximum)." });
    } finally {
        finishSpeech();
    }
}
