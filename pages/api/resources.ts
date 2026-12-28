import { execFile } from "child_process";
import { timingSafeEqual } from "crypto";
import { promisify } from "util";
import type { NextApiRequest, NextApiResponse } from "next";

const run = promisify(execFile);
const python = "/app/venv/bin/python";
const script = "scripts/languages.py";
let busy = "";
let error = "";

export default async function resources(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (process.env.NEXT_PUBLIC_LINGVA_MANAGER !== "1") return res.status(404).end();
    const token = process.env.LINGVA_ADMIN_TOKEN || "";
    if (req.method === "GET") {
        try {
            const { stdout } = await run(python, [script, "list"], { timeout: 15000 });
            return res.json({ ...JSON.parse(stdout), busy, error, enabled: token.length >= 24 });
        } catch {
            return res.status(503).json({ error: "Inventaire indisponible sur ce serveur." });
        }
    }
    if (req.method !== "POST") return res.status(405).end();
    const { action, id, password } = req.body ?? {};
    if (!req.headers["content-type"]?.startsWith("application/json") || token.length < 24 ||
        typeof password !== "string" || Buffer.byteLength(password) !== Buffer.byteLength(token) ||
        !timingSafeEqual(Buffer.from(password), Buffer.from(token)))
        return res.status(403).json({ error: "Clé d’administration incorrecte." });
    if (typeof id !== "string" || !/^(dict:[a-z]+|model:[a-zA-Z_-]+:[a-zA-Z_-]+)$/.test(id) ||
        !["install", "remove"].includes(action)) return res.status(400).json({ error: "Commande invalide." });
    if (busy) return res.status(409).json({ error: "Une opération est déjà en cours." });
    busy = id;
    error = "";
    void run(python, [script, action, id], { timeout: 7200000, maxBuffer: 8 * 1024 * 1024 })
        .catch(() => { error = "Échec de l’opération sur " + id + ". Vérifiez le réseau, le disque et les langues requises."; })
        .finally(() => { busy = ""; });
    return res.status(202).json({ busy });
}
