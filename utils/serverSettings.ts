import { renameSync, writeFileSync } from "fs";
import path from "path";
import { fields, serverFields, ServerValues, validateServer } from "./serverFields";

const root = () => process.env.LINGVA_SETTINGS_DIR || "/home/libretranslate/.local";
export function runningSettings() {
    return validateServer(Object.fromEntries(fields.map(key =>
        [key, Number(process.env[key] || (key === "LINGVA_AUDIO_MIB" && process.env.LINGVA_DOCUMENT_MIB) || serverFields[key][1])])) as ServerValues);
}
export function saveServer(input: ServerValues) {
    const values = validateServer(input);
    const file = path.join(root(), "server.json");
    writeFileSync(file + ".tmp", JSON.stringify(values), { mode: 0o600 });
    renameSync(file + ".tmp", file);
}
