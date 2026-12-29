import { existsSync, renameSync, writeFileSync } from "fs";
import path from "path";
import { fields, serverFields, ServerValues, validateServer } from "./serverFields";

const root = () => process.env.LINGVA_SETTINGS_DIR || "/home/libretranslate/.local";
export function runningSettings() {
    return validateServer(Object.fromEntries(fields.map(key =>
        [key, Number(process.env[key] || serverFields[key][1])])) as ServerValues);
}
export function saveServer(input: ServerValues) {
    const values = validateServer(input);
    if (values.LINGVA_OFFLINE && !runningSettings().LINGVA_OFFLINE &&
        !["en", "fr"].every(code => existsSync(path.join(root(), "share/lingva-dictionaries", code + ".sqlite3"))))
        throw Error("Missing dictionaries");
    const file = path.join(root(), "server.json");
    writeFileSync(file + ".tmp", JSON.stringify(values), { mode: 0o600 });
    renameSync(file + ".tmp", file);
}
