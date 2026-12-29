import type { NextApiRequest, NextApiResponse } from "next";
import { engines } from "@utils/engineSettings";

export default function list(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") return res.status(405).end();
    const available: Record<string, string> = {};
    if (process.env.LINGVA_ENABLE_GOOGLE_SCRAPER === "1") available["google-scraper"] = "externe";
    for (const [id, config] of Object.entries(engines())) {
        if (config.url && config.model) available[id] = config.model;
    }
    res.json(available);
}
