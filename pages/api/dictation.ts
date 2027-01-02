import type { NextApiRequest, NextApiResponse } from "next";
import { installedModels, tinyPacks } from "../../utils/installedModels";

export default function capabilities(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") return res.status(405).end();
    res.json({ models: Object.keys(installedModels()), tinyLanguages: Array.from(new Set(tinyPacks().flatMap(pack => pack.split("-")))) });
}
