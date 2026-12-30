import { admit } from "@utils/admission";
import { execFile } from "child_process";
import { authorized } from "@utils/engineSettings";
import { promisify } from "util";
import type { NextApiRequest, NextApiResponse } from "next";

const run = promisify(execFile);
const python = "/app/venv/bin/python";
export default async function resources(req: NextApiRequest, res: NextApiResponse) {
    if (!admit(req, res)) return;
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).end();
    if (!authorized(req)) return res.status(403).end();
    if (req.body.action !== "storage") return res.status(400).end();
    try {
        const { stdout } = await run("python3", ["scripts/storage.py"], { timeout: 15000 });
        return res.json(JSON.parse(stdout));
    } catch { return res.status(503).end(); }
}
