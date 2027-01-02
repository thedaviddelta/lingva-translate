import { readFileSync } from "fs";
import type { NextApiRequest, NextApiResponse } from "next";
import { authorized } from "@utils/engineSettings";
import { availableCpus, limits, saveLimits, validLimits } from "@utils/performance";

function stat(name: string) {
    try { return readFileSync("/sys/fs/cgroup/" + name, "utf8"); }
    catch { return ""; }
}

export default function performance(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).end();
    if (!authorized(req)) return res.status(403).end();
    if (req.body.settings !== undefined) {
        if (!validLimits(req.body.settings)) return res.status(400).end();
        try { saveLimits(req.body.settings); } catch { return res.status(503).end(); }
    }
    const anon = stat("memory.stat").match(/^anon (\d+)/m)?.[1];
    const cpu = stat("cpu.stat").match(/^usage_usec (\d+)/m)?.[1];
    return res.json({ ...limits(), cores: availableCpus(), memory: anon ? Math.round(Number(anon) / 1048576) : null,
        cpu: cpu ? Math.round(Number(cpu) / 1000000) : null });
}
