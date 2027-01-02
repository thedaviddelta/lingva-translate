import { installedModels } from "@utils/installedModels";
import { switches } from "@utils/featureSettings";
import type { NextApiRequest, NextApiResponse } from "next";
import { nllbAvailable } from "@utils/nllb";
import { engines } from "@utils/engineSettings";

export default async function list(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") return res.status(405).end();
    const available: Record<string, string> = {};
    const flags = switches();
    flags.libretranslate = flags.libretranslate && process.env.LINGVA_TRANSLATION_PROVIDER === "libretranslate";
    const whisper = flags.audio ? Object.keys(installedModels()) : [];
    flags.audio = whisper.length > 0;
    flags.speech = flags.speech && process.env.LINGVA_AUDIO_MODE !== "off";
    flags.dictionary = flags.dictionary && flags.libretranslate && process.env.LINGVA_DICTIONARY_MODE !== "off";
    res.setHeader("X-Lingva-Options", JSON.stringify(flags));
    res.setHeader("X-Lingva-Whisper", whisper.join(","));
    if (flags["google-scraper"]) available["google-scraper"] = "externe";
    for (const [id, config] of Object.entries(engines())) {
        if (flags[id] && config.url && config.model) available[id] = config.model;
    }
    for (const entry of await nllbAvailable()) if (flags[entry.engine]) available[entry.engine] = entry.name;
    res.json(available);
}
