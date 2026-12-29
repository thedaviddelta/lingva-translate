import { switches } from "@utils/featureSettings";
import { isNllb } from "@utils/nllbVersions";
import { nllbResponse } from "@utils/nllb";
import { textLimit } from "@utils/limits";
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
        return res.status(503).json({ error: "Activez les moteurs locaux pour le texte, la voix et le dictionnaire." });
    const { source, target, query } = req.body ?? {};
    if (typeof query !== "string" || !query.trim() || query.length > textLimit(req.body.engine) ||
        typeof source !== "string" || typeof target !== "string" ||
        !isValidCode(source, LanguageType.SOURCE) || !isValidCode(target, LanguageType.TARGET))
        return res.status(400).json({ error: "Langues ou texte invalides." });
    const { engine = "libretranslate", context } = req.body;
    const flags = switches();
    if (flags[engine] === false) return res.status(403).json({ error: "Moteur désactivé." });
    if (isNllb(engine)) return nllbResponse(res, source, target, query, engine);
    if (engine === "google-scraper")
        return googleResponse(res, source, target, query, req.body.googleConfirmed);
    if (engine !== "libretranslate")
        return llmResponse(res, engine, query, source, target, context);

    try {
        const { translation, info } = await getEnrichedTranslation(source, target, query);
        if (!flags.dictionary && info) delete info.dictionary;
        if (!flags.speech || req.body.deferAudio === true) return res.json({ translation, info, audio: {} });
        const detected = source === "auto" ? info?.detectedSource : source;
        const [original, result] = await Promise.all([
            detected && detected !== "auto" ?
                getPronunciationAudio(replaceExceptedCode(LanguageType.TARGET, detected), query) : null,
            getPronunciationAudio(target, translation)
        ]);
        res.json({ translation, info, audio: { query: original, translation: result } });
    } catch {
        res.status(502).json({ error: "Traduction indisponible. Vérifiez la langue source et les modèles installés." });
    }
}
