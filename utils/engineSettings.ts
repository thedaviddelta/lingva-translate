import { readFileSync, renameSync, writeFileSync, mkdirSync } from "fs";
import path from "path";
import { timingSafeEqual } from "crypto";
import type { NextApiRequest } from "next";

export function authorized(req: NextApiRequest) {
    const password = req.body?.password;
    const token = process.env.LINGVA_ADMIN_TOKEN || "";
    return req.headers["content-type"]?.startsWith("application/json") && token.length >= 24 &&
        typeof password === "string" && Buffer.byteLength(password) === Buffer.byteLength(token) &&
        timingSafeEqual(Buffer.from(password), Buffer.from(token));
}

export const ids = ["ollama", "lmstudio", "custom"] as const;
type Id = typeof ids[number];
type Config = { url: string, model: string, key: string };
type Overrides = Partial<Record<Id, Config>>;
const location = () => path.join(process.env.LINGVA_SETTINGS_DIR || "/home/libretranslate/.local", "engines.json");
function read(): Overrides {
    try { return JSON.parse(readFileSync(location(), "utf8")); }
    catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
        throw e;
    }
}

export function engines() {
    const overrides = read();
    return Object.fromEntries(ids.map(id => {
        const prefix = "LINGVA_" + id.toUpperCase();
        return [id, overrides[id] ?? {
            url: process.env[prefix + "_URL"] || "",
            model: process.env[prefix + "_MODEL"] || (id === "ollama" ? "qwen3.5:4b" : ""),
            key: process.env[prefix + "_KEY"] || ""
        }];
    })) as Record<Id, Config>;
}

export function publicSettings() {
    const all = engines();
    return Object.fromEntries(ids.map(id => {
        const { url, model, key } = all[id];
        return [id, { url, model, hasKey: !!key }];
    }));
}

export function configFor(id: Id, input: Config & { clearKey?: boolean }) {
    const parsed = new URL(input.url.trim());
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password ||
        parsed.search || parsed.hash || input.url.length > 2048) throw Error();
    const url = parsed.href.replace(/\/+$/, "");
    const current = engines()[id];
    const model = input.model.trim();
    const key = input.clearKey ? "" : input.key.trim() ||
        (current.url.replace(/\/+$/, "") === url ? current.key : "");
    if (model.length > 256 || key.length > 4096 || /[\r\n]/.test(key + model)) throw Error();
    return { url, key, model };
}

export function save(id: Id, config?: Config) {
    const options = read();
    if (config) options[id] = config;
    else delete options[id];
    const file = location();
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = file + "." + process.pid + ".tmp";
    writeFileSync(temp, JSON.stringify(options), { mode: 0o600, flag: "wx" });
    renameSync(temp, file);
}
