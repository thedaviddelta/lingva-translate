import { tracker } from "@utils/transfer";
import { admit } from "@utils/admission";
import { execFile } from "child_process";
import { authorized } from "@utils/engineSettings";
import { promisify } from "util";
import type { NextApiRequest, NextApiResponse } from "next";

const run = promisify(execFile);
const python = "/app/venv/bin/python";
const script = "scripts/languages.py";
let busy = "";
let error = "";

const transfer = tracker();
export default async function resources(req: NextApiRequest, res: NextApiResponse) {
    if (!admit(req, res)) return;
    res.setHeader("Cache-Control", "no-store");
    const token = process.env.LINGVA_ADMIN_TOKEN || "";
    const admin = req.method === "POST";
    if (!admin && req.method !== "GET") return res.status(405).end();
    if (admin && !authorized(req))
        return res.status(403).json({ error: "Clé d’administration incorrecte." });
    const { action, id } = req.body ?? {};
    if (admin && action === "progress") return res.json(transfer.status());
    if (admin && action === "storage") {
        try {
            const { stdout } = await run("python3", ["scripts/storage.py"], { timeout: 15000 });
            return res.json(JSON.parse(stdout));
        } catch { return res.status(503).end(); }
    }
    if (!admin || action === "list") {
        try {
            const { stdout } = await run(python, [script, "list"], { timeout: 15000 });
            const inventory = JSON.parse(stdout);
            if (admin) return res.json({ ...inventory, busy, error, enabled: true });
            if (busy.startsWith("nllb:")) res.setHeader("X-NLLB-Busy", "1");
            const items = inventory.items
                .filter((item: { installed: boolean }) => item.installed === true)
                .map(({ id, size }: { id: string, size: number }) => ({ id, size, installed: true }));
            return res.json({ items, enabled: token.length >= 24 });
        } catch {
            return res.status(503).json({ error: "Inventaire indisponible sur ce serveur." });
        }
    }
    if (typeof id !== "string" || !/^(dict:[a-z]+|nllb:(?:600m|1\.3b|3\.3b)|model:[a-zA-Z_-]+:[a-zA-Z_-]+)$/.test(id) ||
        !["install", "remove"].includes(action)) return res.status(400).json({ error: "Commande invalide." });
    if (busy) return res.status(409).json({ error: "Une opération est déjà en cours." });
    busy = id;
    error = "";
    void transfer.run(python, [script, action, id], 7200000)
        .catch(() => { error = "Échec de l’opération sur " + id + ". Vérifiez le réseau, le disque et les langues requises."; })
        .finally(() => { busy = ""; });
    return res.status(202).json({ busy });
}
