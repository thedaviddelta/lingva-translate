import { switches, setSwitch } from "@utils/featureSettings";
import { engineNames } from "@utils/switches";
import { nllbAvailable } from "@utils/nllb";
import { runningSettings, saveServer } from "@utils/serverSettings";
import type { NextApiRequest, NextApiResponse } from "next";
import { authorized, ids, configFor, publicSettings, save } from "@utils/engineSettings";

export default async function settings(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).end();
    if (!authorized(req)) return res.status(403).json({ error: "Clé d’administration incorrecte." });
    const { action, id } = req.body;
    try {
        const libre = process.env.LINGVA_TRANSLATION_PROVIDER === "libretranslate" ? ["libretranslate"] : [];
        if (action === "installed") return res.json([...libre, ...(await nllbAvailable()).map(v => v.engine)]);
        if (action === "switches") return res.json(switches());
        if (action === "toggle" || action === "disable") {
            const enabled = action === "disable" ? false : req.body.enabled;
            if (typeof id !== "string" || typeof enabled !== "boolean") return res.status(400).end();
            if (Object.prototype.hasOwnProperty.call(engineNames, id)) {
                const installed = [...libre, "google-scraper", ...(await nllbAvailable()).map(v => v.engine)];
                for (const [name, profile] of Object.entries(publicSettings()))
                    if (profile.url && profile.model) installed.push(name);
                const flags = switches();
                if (enabled && !installed.includes(id))
                    return res.status(400).json({ error: "Installez ou configurez ce moteur avant de l’activer." });
                if (!enabled && !installed.some(name => name !== id && flags[name]))
                    return res.status(400).json({ error: "Gardez au moins un moteur de traduction actif." });
            }
            const result = setSwitch(id, enabled);
            return res.json(action === "disable" ? publicSettings() : result);
        }
        if (action === "unlock") return res.json(publicSettings());
        if (action === "server") return res.json(runningSettings());
        if (action === "saveServer") {
            if (process.env.LINGVA_MANAGED !== "1") return res.status(409).json({ error: "Docker required" });
            saveServer(req.body.values);
            // The Docker supervisor stops the worker processes when Next exits.
            res.once("finish", () => setTimeout(() => process.exit(0), 750));
            return res.json({ restarting: true });
        }
        if (!ids.includes(id)) return res.status(400).end();
        if (action === "reset") save(id);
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
