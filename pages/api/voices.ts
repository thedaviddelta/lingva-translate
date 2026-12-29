import { execFile } from "child_process";
import { promisify } from "util";
import type { NextApiRequest, NextApiResponse } from "next";
import { authorized } from "@utils/engineSettings";

let changing = false;
export default async function voices(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    const publicList = req.method === "GET";
    if (!publicList && req.method !== "POST") return res.status(405).end();
    if (!publicList && !authorized(req)) return res.status(403).end();
    const { action, name } = publicList ? { action: "list", name: "" } : req.body || {};
    if (!["list", "install", "select", "reset", "remove"].includes(action) ||
        typeof name !== "string" || name.length > 32) return res.status(400).end();
    if (changing && action !== "list") return res.status(429).end();
    if (action !== "list") changing = true;
    try {
        const { stdout } = await promisify(execFile)("python3", ["scripts/manage-voices.py", action, name], { timeout: 1200000 });
        return res.json(JSON.parse(stdout));
    } catch { return res.status(503).end(); }
    finally { if (action !== "list") changing = false; }
}
