import { execFile } from "child_process";
import { promisify } from "util";
import type { NextApiRequest, NextApiResponse } from "next";
import { authorized } from "@utils/engineSettings";

let changing = false;
export default async function whisper(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).end();
    if (!authorized(req)) return res.status(403).end();
    const { action, name } = req.body || {};
    if (!["list", "install", "remove"].includes(action) ||
        typeof name !== "string" || (action !== "list" && !["tiny", "base", "small", "turbo"].includes(name))) return res.status(400).end();
    if (changing && action !== "list") return res.status(429).end();
    if (action !== "list") changing = true;
    try {
        const { stdout } = await promisify(execFile)("python3", ["scripts/manage-whisper.py", action, name], { timeout: 7200000 });
        return res.json(JSON.parse(stdout));
    } catch { return res.status(503).end(); }
    finally { if (action !== "list") changing = false; }
}
