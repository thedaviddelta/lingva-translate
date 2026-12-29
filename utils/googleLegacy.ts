import { splitPassages, passageLimit } from "./limits";
import type { NextApiResponse } from "next";
import { LangCode } from "lingva-local";
import { switches } from "./featureSettings";
import { googleText } from "./googleText";

export async function googleResponse(res: NextApiResponse, source: LangCode<"source">,
    target: LangCode<"target">, text: string, confirmed: unknown) {
    if (!switches()["google-scraper"])
        return res.status(503).json({ error: "Google Translate is disabled on this server." });
    if (confirmed !== true)
        return res.status(403).json({ error: "Confirm that you want to send the text to Google." });

    const pieces = splitPassages(text, passageLimit("google-scraper"));
    let translation = "";
    try {
        for (const piece of pieces) {
            if (res.destroyed) return;
            if (!/\p{L}/u.test(piece)) { translation += piece; continue; }
            const value = await googleText(source, target, piece.trim());
            if (!value) throw Error();
            translation += piece.replace(piece.trim(), () => value);
        }
        return res.json({ translation, info: null, audio: {} });
    } catch (error) {
        const status = (error as { response?: { status?: number } })?.response?.status;
        if (status === 429 || status === 403)
            return res.status(status).json({ error: "Google refused or rate-limited the request (" + status + "). Try again later or select LibreTranslate." });
        return res.status(502).json({ error: "Google Translate is unavailable. No other engine was used." });
    }
}
