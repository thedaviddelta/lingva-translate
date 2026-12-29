import type { NextApiRequest, NextApiResponse } from "next";
import { authorized, ids, configFor, publicSettings, save } from "@utils/engineSettings";

export default async function settings(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).end();
    if (!authorized(req)) return res.status(403).json({ error: "Clé d’administration incorrecte." });
    const { action, id } = req.body;
    try {
        if (action === "unlock") return res.json(publicSettings());
        if (!ids.includes(id)) return res.status(400).end();
        if (action === "reset") save(id);
        else if (action === "disable") save(id, { url: "", key: "", model: "" });
        else {
            const config = configFor(id, req.body);
            if (action === "models") {
                const native = id === "ollama";
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 10000);
                try {
                    const response = await fetch(config.url + (native ? "/api/tags" : "/models"), {
                        redirect: "error", signal: controller.signal,
                        headers: config.key ? { Authorization: "Bearer " + config.key } : {}
                    });
                    if (!response.ok) throw Error();
                    const data = await response.json();
                    const list = native ? data.models : data.data;
                    const models = list.map((item: {name?: string, id?: string}) => native ? item.name : item.id)
                        .filter((name: unknown) => typeof name === "string" && name.length <= 256);
                    return res.json({ models });
                } catch {
                    return res.status(502).json({ error: "Liste indisponible. Vérifiez l’adresse et la clé, ou saisissez le modèle manuellement." });
                } finally { clearTimeout(timeout); }
            }
            if (action !== "save" || !config.model) throw Error();
            save(id, config);
        }
        return res.json(publicSettings());
    } catch {
        return res.status(400).json({ error: "Vérifiez l’adresse HTTP(S), le modèle et les droits du volume de configuration." });
    }
}

