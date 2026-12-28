import type { NextApiResponse } from "next";
import { LangCode } from "lingva-scraper";
import { googleText } from "./googleText";

export async function googleResponse(res: NextApiResponse, source: LangCode<"source">,
    target: LangCode<"target">, text: string, confirmed: unknown) {
    if (process.env.LINGVA_ENABLE_GOOGLE_SCRAPER !== "1")
        return res.status(503).json({ error: "Google historique est désactivé sur ce serveur." });
    if (confirmed !== true)
        return res.status(403).json({ error: "Confirmez l’envoi du texte à Google." });

    const pieces = text.match(/[\s\S]{1,600}(?:\s+|$)|[\s\S]{1,600}/gu)!;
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
            return res.status(status).json({ error: "Google refuse ou limite les requêtes (" + status + "). Réessayez plus tard ou sélectionnez LibreTranslate." });
        return res.status(502).json({ error: "Google historique indisponible. Aucun autre moteur n’a été utilisé." });
    }
}
