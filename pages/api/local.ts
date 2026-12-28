import { TEXT_LIMIT } from "@utils/limits";
import { googleResponse } from "@utils/googleLegacy";
import { llmResponse } from "@utils/llm";
import type { NextApiRequest, NextApiResponse } from "next";
import { isValidCode, LanguageType } from "lingva-local";
import { getConfiguredTranslation, translationProvider } from "lingva-local/dist/providers";

export const config = { api: { bodyParser: { sizeLimit: "256kb" } } };

export default async function translate(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).end();
    if (translationProvider() !== "libretranslate")
        return res.status(503).json({ error: "Enable LibreTranslate for local translation." });
    const { source, target, text } = req.body ?? {};
    if (typeof text !== "string" || !text.trim() || text.length > TEXT_LIMIT ||
        typeof source !== "string" || typeof target !== "string" ||
        !isValidCode(source, LanguageType.SOURCE) || !isValidCode(target, LanguageType.TARGET))
        return res.status(400).json({ error: "Invalid languages or text. Enter up to 20,000 characters." });

    const { engine = "libretranslate", context } = req.body;
    if (engine === "google-scraper")
        return googleResponse(res, source, target, text, req.body.googleConfirmed);
    if (engine !== "libretranslate")
        return llmResponse(res, engine, text, source, target, context);

    const pieces = text.split(/(\r\n|\r|\n)/);
    if (pieces.filter(part => /\p{L}/u.test(part)).length > 100)
        return res.status(413).json({ error: "Translate up to 100 lines at a time." });
    try {
        for (let i = 0; i < pieces.length; i += 2) {
            const line = pieces[i];
            if (!/\p{L}/u.test(line)) continue;
            const result = await getConfiguredTranslation(source, target, line.trim());
            pieces[i] = line.replace(/\S.*\S|\S/s, () => result.translation.trim());
        }
        return res.json({ translation: pieces.join("") });
    } catch {
        return res.status(502).json({ error: "Check your LibreTranslate models and choose the source language manually." });
    }
}
