import { existsSync } from "fs";
import { qwenAvailable, qwenSpeech } from "@utils/qwenWorker";
import { speakers, qwenLanguages } from "@utils/speakers";
import { switches } from "@utils/featureSettings";
import type { NextApiRequest, NextApiResponse } from "next";
import { isValidCode, LanguageType } from "lingva-local";
import { getPronunciationAudio } from "@utils/speech";

export const config = { api: { bodyParser: { sizeLimit: "4kb" } } };

export default async function speech(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (!switches().speech) return res.status(403).json({ error: "Fonction désactivée." });
    if (req.method === "GET") return res.json({ qwen: qwenAvailable(), installable: existsSync(process.env.LINGVA_QWEN_PYTHON || "") &&
        process.env.LINGVA_QWEN_MODEL === "/home/libretranslate/.local/share/qwen-tts" });
    if (req.method !== "POST") return res.status(405).end();
    if (req.headers["content-type"]?.split(";")[0] !== "application/json") return res.status(415).end();
    if ((process.env.LINGVA_AUDIO_MODE || "local") !== "local" ||
        process.env.LINGVA_ENABLE_LEGACY_AUDIO === "true") return res.status(403).end();
    const { lang, text } = req.body || {};
    if (typeof lang !== "string" || !isValidCode(lang, LanguageType.TARGET) ||
        typeof text !== "string" || !text.trim() || Array.from(text).length > 200)
        return res.status(400).end();
    const { speaker } = req.body;
    if (speaker !== undefined && (!speakers.includes(speaker) || !qwenLanguages.includes(lang)))
        return res.status(400).end();
    const controller = new AbortController();
    if (speaker) res.once("close", () => controller.abort());
    const audio = speaker ? await qwenSpeech(lang, text, speaker, controller.signal).catch(() => null)
        : await getPronunciationAudio(lang, text).catch(() => null);
    if (!audio?.length) return res.status(503).end();
    const bytes = Buffer.from(audio);
    res.setHeader("Content-Type", bytes.toString("ascii", 0, 4) === "RIFF" ? "audio/wav" : "audio/mpeg");
    res.send(bytes);
}
