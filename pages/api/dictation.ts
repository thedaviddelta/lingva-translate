import type { NextApiRequest, NextApiResponse } from "next";
import { installedModels } from "../../utils/installedModels";

export default function capabilities(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") return res.status(405).end();
    res.json({ models: Object.keys(installedModels()), rewrite: !!process.env.LINGVA_OLLAMA_URL });
}
