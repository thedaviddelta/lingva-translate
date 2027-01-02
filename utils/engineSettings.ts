import { settingsReader } from "./settingsCache";
import { renameSync, writeFileSync, mkdirSync } from "fs";
import path from "path";
import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "crypto";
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
type Envelope = { sealed: string, nonce: string, tag: string };
const cached = settingsReader<Overrides | Envelope>();

function volumeKey() {
    const key = process.env.LINGVA_SETTINGS_KEY;
    if (!key || !/^[a-f0-9]{64}$/i.test(key)) throw Error("Invalid settings key");
    return Buffer.from(key, "hex");
}

function encode(options: Overrides) {
    const json = JSON.stringify(options);
    if (!process.env.LINGVA_SETTINGS_KEY) return json;
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", volumeKey(), nonce);
    const sealed = Buffer.concat([cipher.update(json, "utf8"), cipher.final()]);
    return JSON.stringify({ sealed: sealed.toString("base64"), nonce: nonce.toString("base64"),
        tag: cipher.getAuthTag().toString("base64") });
}
const location = () => path.join(process.env.LINGVA_SETTINGS_DIR || "/home/libretranslate/.local", "engines.json");
function read(): Overrides {
    try {
        const value = cached(location());
        if (!("sealed" in value)) return value;
        const decipher = createDecipheriv("aes-256-gcm", volumeKey(), Buffer.from(value.nonce, "base64"),
            { authTagLength: 16 });
        decipher.setAuthTag(Buffer.from(value.tag, "base64"));
        return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.sealed, "base64")), decipher.final()]).toString("utf8"));
    }
    catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
        throw e;
    }
}

export function engines() {
    const overrides = read();
    return Object.fromEntries(ids.map(id => {
        const prefix = "LINGVA_" + id.toUpperCase();
        return [id, overrides[id] ? { ...overrides[id] } : {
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

export function engineUrl(value: string) {
    const url = new URL(value.trim());
    const allowed = process.env.LINGVA_ENGINE_ORIGINS?.split(",").map(s => s.trim()).filter(Boolean);
    const host = url.hostname.replace(/\.$/, "");
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        url.search || url.hash || value.length > 2048 || (allowed?.length && !allowed.includes(url.origin)) ||
        /^(?:169\.254\.|0\.|metadata\.google\.internal$|\[(?:fe[89ab]|::ffff:|::\]))/i.test(host))
        throw Error("Invalid engine origin");
    return url;
}

export function configFor(id: Id, input: Config & { clearKey?: boolean }) {
    const parsed = engineUrl(input.url);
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
    const temp = file + "." + process.pid + "." + Date.now() + ".tmp";
    writeFileSync(temp, encode(options), { mode: 0o600, flag: "wx" });
    renameSync(temp, file);
}
