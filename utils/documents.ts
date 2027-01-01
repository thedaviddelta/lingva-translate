import { DOCUMENT_MIB, splitPassages, DOCUMENT_PASSAGE_LIMIT } from "@utils/limits";
import { unzipSync, zipSync } from "fflate";

export type DocumentPlan = {
    original: string;
    segments: string[];
    occurrences?: number[];
    spans?: Map<number, string[]>;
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

// Keep one entry per distinct line. Re-read separators from the original on
// export instead of retaining several tokens for every line of a large TXT.
function plainPlan(text: string, bom: boolean, contextual: boolean): DocumentPlan {
    const index = new Map<string, number>();
    const segments: string[] = [];
    const occurrences: number[] = [];
    const lines = linesWithSeparators(text);
    for (let item = lines.next(); !item.done; item = lines.next()) {
        const line = item.value;
        if (!letters.test(line)) continue;
        const key = line.trim();
        const id = index.get(key);
        if (!contextual && id !== undefined) {
            occurrences[id]++;
            continue;
        }
        if (segments.length >= 500000)
            throw new Error("Trop de fragments pour le navigateur. Divisez le document.");
        index.set(key, segments.length);
        segments.push(key);
        occurrences.push(1);
    }
    return { original: text, segments, occurrences, render(values) {
        const chunks: string[] = [];
        let chunk = "";
        let position = 0;
        const source = linesWithSeparators(text);
        for (let item = source.next(); !item.done; item = source.next()) {
            const line = item.value;
            const key = line.trim();
            const id = contextual && letters.test(key) ? position++ : index.get(key);
            chunk += id === undefined ? line : line.replace(key, () => values[id]);
            if (chunk.length >= 65536) {
                chunks.push(chunk);
                chunk = "";
            }
        }
        const preview = chunks.join("") + chunk;
        return { preview, data: new Blob([bom ? "\uFEFF" : "", preview], { type: "text/plain;charset=utf-8" }) };
    }};
}

export function textPlan(text: string, format = "txt", bom = false, contextual = false): DocumentPlan {
    if (!["txt", "srt", "vtt"].includes(format)) throw invalid();
    if (!text.trim() || text.includes("\0") || new Blob([text]).size > DOCUMENT_MIB * 1024 * 1024)
        throw new Error(`Texte vide, binaire ou supérieur à ${DOCUMENT_MIB} Mio.`);
    if (format === "txt") return plainPlan(text, bom, contextual);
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
    const names = new Set<string>();
    const files: Record<string, Uint8Array> = unzipSync(data, { filter(entry) {
        size += entry.originalSize;
        if (names.has(entry.name) || /^[a-z]:|\0/i.test(entry.name) || ++entries > 1500 || size > 40000000 || /(^|[/\\])\.\.([/\\]|$)|vbaProject|^__proto__$|^[/\\]/i.test(entry.name))
            throw invalid();
        names.add(entry.name);
        return true;
    }});
    if (!files["word/document.xml"] || !files["[Content_Types].xml"]) throw invalid();
    const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const groups: Element[][] = [];
    const docs = Object.keys(files).filter(name => /^word\/(document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(name))
        .map(name => {
            const xml = new TextDecoder("utf-8", { fatal: true }).decode(files[name]);
            if (/<!DOCTYPE/i.test(xml)) throw invalid();
            const doc = new DOMParser().parseFromString(xml, "application/xml");
            if (doc.querySelector("parsererror")) throw invalid();
            let previous: Element | undefined;
            for (const node of Array.from(doc.getElementsByTagNameNS(ns, "t"))) {
                const run = node.parentElement;
                if (!letters.test(node.textContent || "")) { previous = undefined; continue; }
                // Never cross paragraph, hyperlink, field, tab or line-break boundaries.
                const simple = run?.localName === "r" && Array.from(run.children).every(c =>
                    c === node || c.localName === "rPr");
                if (simple && previous && run.previousElementSibling === previous) groups[groups.length - 1].push(node);
                else groups.push([node]);
                previous = simple ? run : undefined;
            }
            // The DOM is the authoritative copy until export.
            files[name] = new Uint8Array();
            return { name, doc };
        });
    if (!groups.length) throw invalid();
    const originals = groups.map(group => group.map(node => node.textContent!));
    const spans = new Map<number, string[]>();
    const segments = originals.map((parts, i) => {
        if (parts.length === 1) return parts[0].trim();
        spans.set(i, parts);
        return parts.map((part, j) => "[[T" + (j + 1) + "]]" + part).join("");
    });
    return { original: originals.map(parts => parts.join("")).join("\n"), segments, spans, render(values) {
        const preview = groups.map((group, i) => {
            const parts = spans.has(i) ? JSON.parse(values[i]).parts as string[] : [values[i]];
            group.forEach((node, j) => {
                const original = originals[i][j];
                if (spans.has(i)) {
                    const leading = j === 0 ? original.match(/^\s*/)?.[0] || "" : "";
                    const trailing = j === group.length - 1 ? original.match(/\s*$/)?.[0] || "" : "";
                    node.textContent = leading + parts[j] + trailing;
                    if (/^\s|\s$/.test(node.textContent)) node.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
                } else node.textContent = original.replace(original.trim(), () => parts[j].trim());
            });
            return group.map(node => node.textContent).join("");
        });
        docs.forEach(({ name, doc }) => {
            files[name] = new TextEncoder().encode(new XMLSerializer().serializeToString(doc));
        });
        const output = zipSync(files, { level: 2 });
        checkZipDirectory(output, Object.keys(files).length);
        return { preview: preview.join("\n"), data: new Blob([output],
            { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }) };
    }};
}

// When styles cannot be aligned exactly, keep every translated character in order.
export function distributeWords(text: string, source: string[]) {
    const words = text.match(/\S+\s*/gu) || [];
    const units = words.length >= source.length ? Array.from(words) : Array.from(text);
    const weights = source.map(s => Math.max(1, s.trim().split(/\s+/).length));
    const total = weights.reduce((sum, n) => sum + n, 0);
    let used = 0, pos = 0;
    return weights.map((weight, i) => {
        used += weight;
        const remaining = source.length - i - 1;
        const min = pos + (units.length >= source.length ? 1 : 0);
        const max = units.length - (units.length >= source.length ? remaining : 0);
        const next = Math.min(max, Math.max(min, Math.round(units.length * used / total)));
        const part = units.slice(pos, next).join("");
        pos = next;
        return part;
    });
}

// Keep only completed passages when resuming the same open document.
export async function translatePlan(plan: DocumentPlan, send: (text: string, context?: string) => Promise<string>,
    progress: (done: number, total: number) => void, limit = DOCUMENT_PASSAGE_LIMIT,
    options: { cache?: Map<string, string>, contextual?: boolean, signal?: AbortSignal } = {}) {
    const cache = options.cache || new Map<string, string>();
    const total = plan.occurrences?.reduce((sum, n) => sum + n, 0) ?? plan.segments.length;
    const values: string[] = [];
    let done = 0, context = "", review = 0;
    progress(0, total);
    async function translate(text: string) {
        let output = "";
        for (const piece of splitPassages(text, limit)) {
            options.signal?.throwIfAborted();
            if (!letters.test(piece)) { output += piece; continue; }
            const result = options.contextual ? await send(piece.trim(), (context + output).slice(-800)) : await send(piece.trim());
            if (!result?.trim()) throw invalid();
            output += piece.replace(piece.trim(), () => result);
        }
        return output;
    }
    for (const [i, text] of Array.from(plan.segments.entries())) {
        options.signal?.throwIfAborted();
        const spans = plan.spans?.get(i);
        const key = JSON.stringify([!!spans, context, text]);
        let value = cache.get(key);
        if (value === undefined) {
            if (!spans) value = await translate(text);
            else {
                let marked = "";
                if (options.contextual && text.length <= limit && !spans.some(v => /\[\[T\d+\]\]/.test(v))) {
                    try { marked = await translate(text); }
                    catch (e) { if (!(e instanceof Error && e.message === "EPUB_MARKERS")) throw e; }
                }
                const pieces = marked.split(/\[\[T\d+\]\]/).slice(1);
                const markers = (s: string) => s.match(/\[\[T\d+\]\]/g)?.join();
                if (marked.startsWith("[[T1]]") && markers(marked) === markers(text) && pieces.every(v => v.trim())) {
                    value = JSON.stringify({ parts: pieces, review: false });
                } else {
                    const whole = await translate(spans.join("").trim());
                    value = JSON.stringify({ parts: distributeWords(whole, spans), review: true });
                }
            }
            cache.set(key, value);
        }
        if (spans && JSON.parse(value).review) review++;
        values.push(value);
        if (options.contextual) context = (context + "\n" + (spans ? JSON.parse(value).parts.join(" ") : value)).slice(-800);
        done += plan.occurrences?.[i] ?? 1;
        progress(done, total);
    }
    options.signal?.throwIfAborted();
    return { ...plan.render(values), review };
}
