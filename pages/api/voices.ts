import { tracker } from "@utils/transfer";
import { admit } from "@utils/admission";
import type { NextApiRequest, NextApiResponse } from "next";
import { authorized } from "@utils/engineSettings";

let changing = false;
const transfer = tracker();
export default async function voices(req: NextApiRequest, res: NextApiResponse) {
    if (!admit(req, res)) return;
    res.setHeader("Cache-Control", "no-store");
    const publicList = req.method === "GET";
    if (!publicList && req.method !== "POST") return res.status(405).end();
    if (!publicList && !authorized(req)) return res.status(403).end();
    const { action, name } = publicList ? { action: "list", name: "" } : req.body || {};
    if (action === "progress") return res.json(transfer.status());
    if (!["list", "install", "select", "reset", "remove"].includes(action) ||
        typeof name !== "string" || name.length > 32) return res.status(400).end();
    if (changing && action !== "list") return res.status(429).end();
    if (action !== "list") changing = true;
    try {
        const { stdout } = await transfer.run("python3", ["scripts/manage-voices.py", action, name], 1200000);
        return res.json(JSON.parse(stdout));
    } catch { return res.status(503).end(); }
    finally { if (action !== "list") changing = false; }
}
