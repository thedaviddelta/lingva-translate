import { TEXT_LIMIT } from "@utils/limits";
import { googleResponse } from "@utils/googleLegacy";
import { llmResponse } from "@utils/llm";
import type { NextApiRequest, NextApiResponse } from "next";
import { isValidCode, LanguageType, replaceExceptedCode } from "lingva-local";
import { translationProvider } from "lingva-local/dist/providers";
import { getEnrichedTranslation, getPronunciationAudio } from "@utils/translationServer";

export default async function text(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).end();
    if (translationProvider() !== "libretranslate" || process.env.LINGVA_DICTIONARY_MODE === "wiktionary"
        || process.env.LINGVA_AUDIO_MODE === "legacy" || process.env.LINGVA_ENABLE_LEGACY_AUDIO === "true")
        return res.status(503).json({ error: "Enable local translation, speech and dictionary services." });
    const { source, target, query } = req.body ?? {};
    if (typeof query !== "string" || !query.trim() || query.length > TEXT_LIMIT ||
        typeof source !== "string" || typeof target !== "string" ||
        !isValidCode(source, LanguageType.SOURCE) || !isValidCode(target, LanguageType.TARGET))
        return res.status(400).json({ error: "Invalid languages or text. Enter up to 20,000 characters." });
    const { engine = "libretranslate", context } = req.body;
    if (engine === "google-scraper")
        return googleResponse(res, source, target, query, req.body.googleConfirmed);
    if (engine !== "libretranslate")
        return llmResponse(res, engine, query, source, target, context);

    try {
        const { translation, info } = await getEnrichedTranslation(source, target, query);
        const detected = source === "auto" ? info?.detectedSource : source;
        const [original, result] = await Promise.all([
            detected && detected !== "auto" ?
                getPronunciationAudio(replaceExceptedCode(LanguageType.TARGET, detected), query) : null,
            getPronunciationAudio(target, translation)
        ]);
        res.json({ translation, info, audio: { query: original, translation: result } });
    } catch {
        res.status(502).json({ error: "Translation unavailable. Check the source language and installed models." });
    }
}
