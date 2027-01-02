import { readFileSync, renameSync, writeFileSync } from "fs";
import path from "path";
import { engineNames, featureNames, Switches } from "./switches";

const location = () => path.join(process.env.LINGVA_SETTINGS_DIR || "/home/libretranslate/.local", "switches.json");
export function switches(): Switches {
    let saved: Switches = {};
    try { saved = JSON.parse(readFileSync(location(), "utf8")); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    const values = Object.fromEntries([...Object.keys(featureNames), ...Object.keys(engineNames)].map(id => [
        id, saved[id] ?? (id !== "google-scraper" || (process.env.LINGVA_ENABLE_GOOGLE_SCRAPER ?? (process.env.LINGVA_DEFAULT_ENGINE === "google-scraper" ? "1" : "0")) === "1")
    ]));
    // Preserve existing restrictions when migrating separate file and EPUB settings.
    values.files = values.files && saved.books !== false;
    return { ...values, books: values.files } as Switches;
}
export function setSwitch(id: string, enabled: boolean) {
    const values = switches();
    if (!Object.prototype.hasOwnProperty.call(values, id) || typeof enabled !== "boolean") throw Error();
    if (id === "files" || id === "books") values.files = values.books = enabled;
    else values[id] = enabled;
    const dest = location();
    writeFileSync(dest + ".tmp", JSON.stringify(values), { mode: 0o600 });
    renameSync(dest + ".tmp", dest);
    return values;
}
