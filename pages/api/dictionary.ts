import type { NextApiRequest, NextApiResponse } from "next";
import { execFile } from "child_process";
import { switches } from "@utils/featureSettings";
import { admit } from "@utils/admission";

export const config = { api: { bodyParser: { sizeLimit: "16kb" } } };
let active = 0;
export default async function dictionary(req: NextApiRequest, res: NextApiResponse) {
    if (!admit(req, res)) return;
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).end();
    if (!switches().dictionary || process.env.LINGVA_DICTIONARY_MODE !== "local") return res.status(403).end();
    const { terms, source, target, context = "", other = "" } = req.body || {};
    if (![source, target].every(x => typeof x === "string" && /^[a-z]{2,3}$/.test(x)) ||
        !Array.isArray(terms) || terms.length !== 1 ||
        !terms.every(x => typeof x === "string" && x.trim() && x.length <= 100) ||
        ![context, other].every(x => typeof x === "string" && x.length <= 500)) return res.status(400).end();
    if (active >= 6) return res.status(429).end();
    active++;
    try {
        const result = await new Promise<string>((resolve, reject) => {
            const child = execFile("python3", ["scripts/lookup.py"], { timeout: 5000, maxBuffer: 2097152 },
                (error, output) => error ? reject(error) : resolve(output));
            child.stdin?.on("error", reject);
            child.stdin?.end(JSON.stringify({ terms, source, target, context, other }));
        });
        res.json(JSON.parse(result));
    } catch { res.status(503).end(); }
    finally { active--; }
}
