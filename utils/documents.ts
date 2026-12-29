import { DOCUMENT_MIB, splitPassages, DOCUMENT_PASSAGE_LIMIT } from "@utils/limits";
import { unzipSync, zipSync } from "fflate";

export type DocumentPlan = {
    original: string;
    segments: string[];
    render: (values: string[]) => { preview: string; data: Blob };
};

const letters = /\p{L}/u;
const invalid = () => new Error("Document endommagé ou format non pris en charge.");

function* linesWithSeparators(text: string) {
    let start = 0;
    const breaks = /\r\n|\n|\r/g;
    let match: RegExpExecArray | null;
    while ((match = breaks.exec(text))) {
        yield text.slice(start, match.index);
        yield match[0];
        start = match.index! + match[0].length;
    }
    yield text.slice(start);
}

export function textPlan(text: string, format = "txt", bom = false): DocumentPlan {
    if (!["txt", "srt", "vtt"].includes(format)) throw invalid();
    if (!text.trim() || text.includes("\0") || new Blob([text]).size > DOCUMENT_MIB * 1024 * 1024)
        throw new Error(`Texte vide, binaire ou supérieur à ${DOCUMENT_MIB} Mio.`);
    const segments: string[] = [];
    const tokens: (number | string)[] = [];
    const subtitle = format === "srt" || format === "vtt";
    if (format === "vtt" && !/^WEBVTT(?:\s|$)/.test(text)) throw invalid();
    let cue = false, skip = false, count = 0;
    // Iterate instead of allocating an array for every line of a dense file.
    const lines = linesWithSeparators(text);
    for (let item = lines.next(); !item.done; item = lines.next()) {
        const line = item.value;
        if (tokens.length > 500000)
            throw new Error("Trop de fragments pour le navigateur. Divisez le document.");
        if (subtitle) {
            if (!line.trim() && !/[\r\n]/.test(line)) cue = skip = false;
            if (!cue && /^(NOTE|STYLE|REGION|WEBVTT)(\s|$)/.test(line)) skip = true;
            if (!skip && /^(?:\d+:)?\d{2}:\d{2}[.,]\d{3}\s+-->\s+(?:\d+:)?\d{2}:\d{2}[.,]\d{3}/.test(line.trim())) {
                cue = true;
                count++;
                tokens.push(line);
                continue;
            }
            if (!cue) {
                tokens.push(line);
                continue;
            }
        }
        const parts = subtitle ? line.split(/(<[^>]+>|\{\\[^}]*\}|&(?:#\w+|\w+);)/g) : [line];
        parts.forEach((part, i) => {
            if (i % 2 || !letters.test(part)) {
                tokens.push(part);
                return;
            }
            const value = part.trim();
            tokens.push(part.slice(0, part.indexOf(value)), segments.length, part.slice(part.indexOf(value) + value.length));
            segments.push(value);
        });
    }
    if (subtitle && !count) throw invalid();
    return { original: text, segments, render(values) {
        const preview = tokens.map(t => typeof t === "number" ? values[t] : t).join("");
        return { preview, data: new Blob([bom ? "\uFEFF" : "", preview], { type: format === "vtt" ? "text/vtt;charset=utf-8" : "text/plain;charset=utf-8" }) };
    }};
}

// These exports have neither a ZIP comment nor ZIP64 records. Check the directory
// before handing the result to Word, including in the minified production build.
export function checkZipDirectory(bytes: Uint8Array, count: number) {
    if (bytes.length < 22) throw invalid();
    const end = bytes.length - 22;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const start = view.getUint32(end + 16, true);
    if (view.getUint32(end, true) !== 0x06054b50 || view.getUint16(end + 10, true) !== count ||
        start >= end || view.getUint32(start, true) !== 0x02014b50 ||
        view.getUint32(end + 12, true) !== end - start) throw invalid();
}

export function wordPlan(data: Uint8Array): DocumentPlan {
    let size = 0, entries = 0;
    const files = unzipSync(data, { filter(entry) {
        size += entry.originalSize;
        if (++entries > 1500 || size > 40000000 || /(^|[/\\])\.\.([/\\]|$)|vbaProject|^__proto__$|^[/\\]/i.test(entry.name))
            throw invalid();
        return true;
    }});
    if (!files["word/document.xml"] || !files["[Content_Types].xml"]) throw invalid();
    const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const nodes: Element[] = [];
    const docs = Object.keys(files).filter(name => /^word\/(document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(name))
        .map(name => {
            const xml = new TextDecoder("utf-8", { fatal: true }).decode(files[name]);
            if (/<!DOCTYPE/i.test(xml)) throw invalid();
            const doc = new DOMParser().parseFromString(xml, "application/xml");
            if (doc.querySelector("parsererror")) throw invalid();
            for (const node of Array.from(doc.getElementsByTagNameNS(ns, "t")))
                if (letters.test(node.textContent || "")) nodes.push(node);
            return { name, doc };
        });
    if (!nodes.length) throw invalid();
    const originals = nodes.map(node => node.textContent!);
    const segments = originals.map(v => v.trim());
    return { original: originals.join("\n"), segments, render(values) {
        nodes.forEach((node, i) => {
            node.textContent = originals[i].replace(segments[i], () => values[i]);
        });
        docs.forEach(({ name, doc }) => {
            files[name] = new TextEncoder().encode(new XMLSerializer().serializeToString(doc));
        });
        const output = zipSync(files, { level: 2 });
        checkZipDirectory(output, Object.keys(files).length);
        return { preview: values.join("\n"), data: new Blob([output],
            { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }) };
    }};
}

// Keep a single request in flight so cancellation prevents all subsequent work.
export async function translatePlan(plan: DocumentPlan, send: (text: string) => Promise<string>,
    progress: (done: number, total: number) => void, limit = DOCUMENT_PASSAGE_LIMIT) {
    const cache = new Map<string, string>();
    const result: string[] = [];
    const total = plan.segments.length;
    progress(0, total);
    for (const segment of plan.segments) {
        if (!cache.has(segment)) {
            const pieces = splitPassages(segment, limit);
            const translated: string[] = [];
            for (const piece of pieces) {
                if (!letters.test(piece)) translated.push(piece);
                else {
                    const value = await send(piece.trim());
                    translated.push(piece.replace(piece.trim(), () => value));
                }
            }
            cache.set(segment, translated.join(""));
        }
        result.push(cache.get(segment)!);
        progress(result.length, total);
    }
    return plan.render(result);
}
