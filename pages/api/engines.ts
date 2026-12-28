import type { NextApiRequest, NextApiResponse } from "next";
import { engines } from "@utils/llm";

export default function list(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") return res.status(405).end();
    res.json({ "google-scraper": process.env.LINGVA_ENABLE_GOOGLE_SCRAPER === "1" ? "external" : "",
        ...Object.fromEntries(Object.entries(engines()).map(([id, config]) =>
        [id, config.url && config.model || ""])) });
}
