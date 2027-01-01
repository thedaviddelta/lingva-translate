import { asrPackNames } from "@utils/asrPacks";
import { tracker } from "@utils/transfer";
import { admit } from "@utils/admission";
import type { NextApiRequest, NextApiResponse } from "next";
import { authorized } from "@utils/engineSettings";

let changing = false;
const transfer = tracker();
export default async function whisper(req: NextApiRequest, res: NextApiResponse) {
    if (!admit(req, res)) return;
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).end();
    if (!authorized(req)) return res.status(403).end();
    const { action, name } = req.body || {};
    if (action === "progress") return res.json(transfer.status());
    if (!["list", "install", "remove"].includes(action) ||
        typeof name !== "string" || (action !== "list" && !["tiny", "base", "small", "turbo", ...Object.keys(asrPackNames), "qwen-tts"].includes(name))) return res.status(400).end();
    if (changing && action !== "list") return res.status(429).end();
    if (action !== "list") changing = true;
    try {
        const { stdout } = await transfer.run("python3", ["scripts/manage-whisper.py", action, name], 7200000);
        return res.json(JSON.parse(stdout));
    } catch { return res.status(503).end(); }
    finally { if (action !== "list") changing = false; }
}
