export const REQUEST_BYTES = 1024 * 1024;
export const requestTooLarge = (json: string) =>
    json.length > REQUEST_BYTES || new Blob([json]).size > REQUEST_BYTES;
export const requestSizeError = "La requête dépasse 1 Mio. Utilisez le mode Document pour découper le texte.";

// Leave room for JSON escaping (six bytes per UTF-16 unit) in the 1 MiB API body.
function positive(value: string | undefined, fallback: number, max: number) {
    const n = Number(value ?? fallback);
    if (!Number.isSafeInteger(n) || n < 1 || n > max) throw Error("Invalid Lingva limit: " + value);
    return n;
}
const configured = process.env.LT_CHAR_LIMIT || "-1";
const libreLimit = configured === "-1" ? Infinity : positive(configured, 1, 2147483647);
export const DOCUMENT_PASSAGE_LIMIT = Math.min(libreLimit, 170000);
export const DOCUMENT_MIB = positive(process.env.LINGVA_DOCUMENT_MIB, 20, 2048);
export const AUDIO_MIB = positive(process.env.LINGVA_AUDIO_MIB, DOCUMENT_MIB, 2048);
export const AUDIO_MINUTES = positive(process.env.LINGVA_AUDIO_MINUTES, 5, 120);
export const MEDIA_BYTES = DOCUMENT_MIB * 1024 * 1024;

export function textLimit(engine = "libretranslate") {
    return engine === "libretranslate" ? libreLimit : Infinity;
}

export function passageLimit(engine: string) {
    return engine === "libretranslate" ? DOCUMENT_PASSAGE_LIMIT : engine === "google-scraper" ? 600 : 1200;
}

export function splitPassages(text: string, limit: number) {
    const parts: string[] = [];
    let start = 0;
    while (start + limit < text.length) {
        let end = start + limit;
        if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
        if (end === start) throw Error("Limite trop basse pour ce caractère.");
        const boundary = text.slice(start, end).search(/\s\S*$/);
        if (boundary >= 0) end = start + boundary + 1;
        parts.push(text.slice(start, end));
        start = end;
    }
    parts.push(text.slice(start));
    return parts;
}
