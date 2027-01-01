import { isNllb } from "@utils/nllbVersions";
import { decodeHTMLStrict, decodeXML } from "entities";
import { unzipSync, zipSync, Zippable } from "fflate";
import { checkZipDirectory, distributeWords } from "./documents";

type Slot = { index: number; text: string; linked?: boolean; marked: boolean };
type Section = { path: string; tokens: string[]; blocks: Slot[][]; language: number[] };
type Send = (text: string, context?: string) => Promise<string>;
type Progress = (done: number, total: number, path: string) => void;

const mime = "application/epub+zip";
const dc = "http://purl.org/dc/elements/1.1/";
const protectedTags = new Set("script style code pre kbd samp math svg rt rp audio video canvas iframe object template".split(" "));
const inline = new Set("a em i b strong abbr span sub sup del ins small mark q u s cite label time bdi bdo ruby big font var dfn".split(" "));
const letters = /\p{L}/u;
const entity = /&[a-zA-Z][a-zA-Z0-9]+;/g;
const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const normalized = (s: string) => s.trim().replace(/[\r\n\t ]+/g, " ");
const elements = (doc: Document, tag: string) => Array.from(doc.getElementsByTagNameNS("*", tag));
const invalid = (part: string) => new Error("EPUB invalide ou non pris en charge · " + part);

function xml(text: string, path: string) {
    // No internal entity declarations. HTML named entities in EPUB 2 are
    // resolved only in the validation copy. Original markup stays untouched.
    if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(text)) throw invalid(path);
    const safe = text.replace(entity, name => {
        if (decodeXML(name) !== name) return name;
        const decoded = decodeHTMLStrict(name);
        return decoded === name ? name : xmlEscape(decoded);
    });
    const doc = new DOMParser().parseFromString(safe, "application/xml");
    if (elements(doc, "parsererror").length) throw invalid(path);
    return doc;
}

function relative(base: string, href: string) {
    const parts = base.split("/").slice(0, -1);
    const name = decodeURIComponent(href.split(/[?#]/)[0]);
    if (/^\/|\\|^[a-z]+:/i.test(name)) throw invalid(href);
    for (const part of name.split("/")) {
        if (part === "..") {
            if (!parts.length) throw invalid(href);
            parts.pop();
        } else if (part && part !== ".") parts.push(part);
    }
    return parts.join("/");
}

// Keep the original lexical representation, including namespace prefixes,
// quote style, comments, processing instructions and self-closing tags.
function section(path: string, text: string, kind: string): Section {
    const doc = xml(text, path);
    const nodes = doc.getElementsByTagName("*");
    const tokens = text.match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+/g) || [];
    if (tokens.join("") !== text) throw invalid(path);
    const stack: { node: Element; blocked: boolean; boundary: boolean }[] = [];
    let cursor = 0;
    const blocks: Slot[][] = [];
    const language: number[] = [];
    let block: Slot[] = [];
    function flush() {
        if (block.length) blocks.push(block);
        block = [];
    }
    tokens.forEach((value, index) => {
        if (value.startsWith("<")) {
            if (/^<[!?]/.test(value)) { flush(); return; }
            if (value.startsWith("</")) {
                if (stack.pop()?.boundary) flush();
                return;
            }
            const node = nodes[cursor++];
            if (!node) throw invalid(path);
            const name = node.localName;
            const blocked = !!stack[stack.length - 1]?.blocked || protectedTags.has(name) ||
                node.getAttribute("translate") === "no" || node.hasAttribute("hidden") ||
                /(^|\s)notranslate(\s|$)/.test(node.getAttribute("class") || "");
            const boundary = blocked || !inline.has(name);
            if (boundary) flush();
            if (!value.endsWith("/>")) stack.push({ node, blocked, boundary });
            return;
        }
        const current = stack[stack.length - 1];
        if (!current || current.blocked) return;
        const node = current.node;
        if (kind === "opf") {
            if (node.namespaceURI !== dc) return;
            if (node.localName === "language") language.push(index);
            if (!["title", "description"].includes(node.localName)) return;
        } else if (kind === "ncx") {
            if (node.localName !== "text" || stack.some(item => item.node.localName === "docAuthor")) return;
        } else if (node.localName !== "title" && !stack.some(item => item.node.localName === "body")) return;
        const decoded = decodeHTMLStrict(value);
        if (!letters.test(decoded)) {
            if (decoded.length) flush();
            return;
        }
        block.push({ index, text: decoded, linked: stack.some(item => item.node.localName === "a"), marked: inline.has(node.localName) });
    });
    flush();
    if (stack.length || cursor !== nodes.length) throw invalid(path);
    return { path, tokens, blocks, language };
}

function phrase(block: Slot[]) {
    return normalized(block.map(s => s.text).join(""));
}

function reconstruct(block: Slot[], parts: string[]) {
    return normalized(parts.map((s, i) => block[i].text.replace(block[i].text.trim(), () => s)).join(""));
}

// Send boundaries, never the XHTML. Only accept one nonempty translation
// per slot in source order. A lost or duplicated marker triggers realignment.
async function markedBlock(block: Slot[], send: Send, limit: number) {
    if (block.filter(slot => slot.marked).length < 2 || block.some(slot => slot.text.includes("[["))) return;
    const input = block.map((slot, i) => (i ? "[[T" + i + "]]" : "") + slot.text).join("").trim();
    if (input.length > limit) return;
    const answer = await send(input);
    const tokens = answer.split(/(\[\[T\d+\]\])/g);
    if (tokens.length !== block.length * 2 - 1) return;
    const parts: string[] = [];
    for (let i = 0; i < block.length; i++) {
        if (i && tokens[i * 2 - 1] !== "[[T" + i + "]]") return;
        const part = tokens[i * 2].trim();
        if (!letters.test(part) || /\[\[|\]\]|<[^>]+>/.test(part)) return;
        parts.push(part);
    }
    return recoverLayout(block, parts, await send(phrase(block)));
}

// Validate both marker hints and isolated fragments against the whole translation.
function recoverLayout(block: Slot[], parts: string[], sentence: string) {
    const source = phrase(block);
    let whole = normalized(sentence);
    if (!/[.!?。！？]$/u.test(source)) whole = whole.replace(/[.!?。！？]$/u, "");
    if (reconstruct(block, parts) === whole) return { parts, fallback: false };
    const words = whole.split(" ");
    const counts = parts.map(part => normalized(part).split(" ").length);
    if (counts.reduce((sum, n) => sum + n, 0) !== words.length) return;
    let offset = 0;
    const adjusted = counts.map(count => {
        const value = words.slice(offset, offset + count).join(" ");
        offset += count;
        return value;
    });
    if (adjusted.every(value => letters.test(value)) && reconstruct(block, adjusted) === whole)
        return { parts: adjusted, fallback: true };
}

async function align(block: Slot[], send: Send) {
    const sentence = await send(phrase(block));
    if (block.length === 1) return { parts: [sentence], fallback: false };
    // A decorated first letter belongs to the first translated word.
    if (block.length === 2 && block[0].marked && Array.from(block[0].text).length === 1 &&
        !/^\s/.test(block[1].text) && Array.from(sentence).length > 1) {
        const [first, ...rest] = Array.from(sentence);
        return { parts: [first, rest.join("")], fallback: false };
    }
    const parts = block.map(() => "");
    let start = 0, pending = -1;
    let valid = true;
    for (let i = 0; i < block.length; i++) {
        if (!block[i].marked) {
            if (pending !== -1) { valid = false; break; }
            pending = i;
            continue;
        }
        const anchor = await send(normalized(block[i].text));
        const haystack = sentence.toLowerCase();
        let key = anchor.toLowerCase();
        // An isolated noun phrase may gain an article absent from the marked span.
        // Match only whole words and keep the article from the full translation.
        if (pending >= 0 && !haystack.includes(key, start)) {
            const noun = key.replace(/^(?:le|la|les|un|une|des|the|a|an)\s+/u, "");
            const at = haystack.indexOf(noun, start);
            if (noun !== key && at > start && /\s/u.test(haystack[at - 1]) &&
                !/[\p{L}\p{N}]/u.test(haystack[at + noun.length] || "")) key = noun;
        }
        const position = haystack.indexOf(key, start);
        if (position < 0 || haystack.indexOf(key, position + key.length) >= 0 ||
            (pending < 0 && sentence.slice(start, position).trim())) { valid = false; break; }
        if (pending >= 0) parts[pending] = sentence.slice(start, position).trim();
        parts[i] = sentence.slice(position, position + key.length);
        start = position + key.length;
        pending = -1;
    }
    if (pending >= 0) parts[pending] = sentence.slice(start).trim();
    else if (sentence.slice(start).trim()) valid = false;
    if (valid && parts.every(p => letters.test(p)) &&
        reconstruct(block, parts) === normalized(sentence))
        return { parts, fallback: false };
    // An adjective by itself may have the wrong gender. If both surrounding
    // phrases match exactly, recover the inflected phrase from the sentence.
    for (let i = 0; i < block.length; i++) parts[i] = await send(normalized(block[i].text));
    const marked = block.findIndex(slot => slot.marked);
    if (marked >= 0 && block.length <= 3 && block.filter(slot => slot.marked).length === 1 &&
        marked <= 1 && marked >= block.length - 2) {
        const left = marked === 1 ? parts[0] : "";
        const right = marked < block.length - 1 ? parts[marked + 1] : "";
        if (left.length + right.length < sentence.length &&
            sentence.slice(0, left.length).toLowerCase() === left.toLowerCase() &&
            sentence.slice(sentence.length - right.length).toLowerCase() === right.toLowerCase()) {
            const middle = sentence.slice(left.length, sentence.length - right.length).trim();
            const attempt = parts.slice();
            if (left) attempt[0] = sentence.slice(0, left.length);
            if (right) attempt[marked + 1] = sentence.slice(sentence.length - right.length);
            attempt[marked] = middle;
            if (letters.test(middle) && reconstruct(block, attempt) === normalized(sentence))
                return { parts: attempt, fallback: false };
        }
    }
    const recovered = recoverLayout(block, parts, sentence);
    if (recovered) return recovered;
    if (!block.some(slot => slot.linked)) {
        const whole = /[.!?。！？]$/u.test(phrase(block)) ? sentence : sentence.replace(/\s*[.!?。！？]$/u, "");
        const adjusted = distributeWords(whole, block.map(slot => slot.text)).map(s => s.trim());
        if (adjusted.every(Boolean) && reconstruct(block, adjusted) === normalized(whole))
            return { parts: adjusted, fallback: true };
    }
    return { parts, fallback: true };
}

function encoding(bytes: Uint8Array) {
    if (bytes[0] === 255 && bytes[1] === 254) return "utf-16le";
    if (bytes[0] === 254 && bytes[1] === 255) return "utf-16be";
    return "utf-8";
}

function encodeLike(source: Uint8Array, value: string) {
    const charset = encoding(source);
    if (charset === "utf-8") {
        const bom = source[0] === 239 && source[1] === 187 && source[2] === 191;
        return new TextEncoder().encode((bom ? "\uFEFF" : "") + value);
    }
    const result = new Uint8Array(2 + value.length * 2);
    const view = new DataView(result.buffer);
    result.set(source.subarray(0, 2));
    for (let i = 0; i < value.length; i++) view.setUint16(2 + i * 2, value.charCodeAt(i), charset === "utf-16le");
    return result;
}

// Prefer complete sentences. Fall back to word boundaries for oversized sentences.
export function bookChunks(input: string, limit = 1200) {
    if (![600, 900, 1200].includes(limit)) throw new RangeError("Taille de passage invalide");
    const pattern = new RegExp(String.raw`[\s\S]{1,${limit}}(?:\s+|$)|[\s\S]{1,${limit}}`, "gu");
    const chunks: string[] = [];
    let current = "";
    for (const sentence of input.split(/(?<=[.!?…])(?=\s)|(?<=[。！？])/u)) {
        if (current && current.length + sentence.length > limit) {
            chunks.push(current);
            current = "";
        }
        const pieces = sentence.match(pattern) || [];
        if (pieces.length > 1) chunks.push(...pieces.slice(0, -1));
        current += pieces[pieces.length - 1] || "";
    }
    if (current) chunks.push(current);
    return chunks;
}

export const bookTokenSizes = [300, 450, 800];
type Measure = (text: string) => number;
type Fragment = { slot: Slot; text: string; block: number };
const formatPassage = (items: Fragment[]) => items.map(({ text, block }, i) =>
    (i ? (block === items[i - 1].block ? "" : "\n\n") + "[[T" + i + "]]" : "") + text).join("").trim();

// Keep XHTML out of the model. Project sentence boundaries back onto the
// original text nodes, so even a sentence with nested emphasis stays intact.
function passages(blocks: Slot[][], limit: number, measure: Measure) {
    const groups: Fragment[][] = [];
    let current: Fragment[] = [];
    function flush() {
        if (current.length) groups.push(current);
        current = [];
    }
    function add(items: Fragment[]) {
        const size = measure(formatPassage(items));
        if (current.length && (size > limit || measure(formatPassage([...current, ...items])) > limit)) flush();
        for (const item of items) current.push(item);
    }
    const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
    blocks.forEach((slots, block) => {
        const items = slots.map(slot => ({ slot, block, text: slot.text }));
        const text = items.map(s => s.text).join("");
        if (measure(formatPassage(items)) <= limit) return add(items);
        flush();
        let cursor = 0, offset = 0, start = 0;
        for (const { index, segment } of Array.from(segmenter.segment(text))) {
            const end = index + segment.length;
            if (end < text.length && /\b(?:Mr|Mrs|Ms|Dr|Prof|St|Mme|M|Jr|Sr|e\.g|i\.e)\.\s*$/iu.test(segment)) continue;
            const sentence: Fragment[] = [];
            while (cursor < slots.length && offset < end) {
                const slot = slots[cursor];
                const value = slot.text.slice(Math.max(0, start - offset), end - offset);
                if (value) sentence.push({ slot, block, text: value });
                if (offset + slot.text.length > end) break;
                offset += slot.text.length;
                cursor++;
            }
            start = end;
            // A single sentence can exceed the target. Never cut a word or marker.
            if (sentence.length) add(sentence);
        }
        flush();
    });
    flush();
    return groups;
}

async function renderPassage(items: Fragment[], send: Send, output: Map<number, string>, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) throw new DOMException("Annulé", "AbortError");
    const input = formatPassage(items);
    const append = (item: Fragment, value: string) =>
        output.set(item.slot.index, (output.get(item.slot.index) || "") + value);
    if (!letters.test(items.map(item => item.text).join(""))) {
        items.forEach(item => append(item, item.text));
        return false;
    }
    if (input.length > 8192) throw invalid("phrase de plus de 8 192 caractères");
    const literal = items.some(item => /\[\[T\d+\]\]/.test(item.text));
    let answer = "";
    if (!literal || items.length === 1) {
        try { answer = await send(input); }
        catch (error) {
            if (!(error instanceof Error) || error.message !== "EPUB_MARKERS" || items.length === 1) throw error;
        }
    }
    const parts = literal ? [answer] : answer.split(/\[\[T\d+\]\]/);
    const markers = answer.match(/\[\[T\d+\]\]/g) || [];
    if (parts.length === items.length && (literal || markers.every((m, i) => m === "[[T" + (i + 1) + "]]")) &&
        parts.every((part, i) => (!letters.test(items[i].text) || letters.test(part)) && !/<[^>]+>/.test(part))) {
        items.forEach((item, i) => append(item, item.text.trim() ?
            item.text.replace(item.text.trim(), () => parts[i].trim()) : item.text));
        return false;
    }
    if (items.length === 1) throw invalid("traduction non valide");
    // Discard the whole malformed response. Retry at paragraph boundaries first.
    const split = items.findIndex((item, i) => i > 0 && item.block !== items[0].block);
    if (split > 0) {
        await renderPassage(items.slice(0, split), send, output, signal);
        await renderPassage(items.slice(split), send, output, signal);
    } else {
        const slots = items.map(({ slot, text }) => ({ ...slot, text }));
        const { parts } = await align(slots, send);
        items.forEach((item, i) => append(item, item.text.replace(item.text.trim(), () => parts[i])));
    }
    return true;
}

export function epubPlan(bytes: Uint8Array, measure?: Measure) {

    let size = 0;
    const names = new Set<string>();
    const files = unzipSync(bytes, { filter(entry) {
        size += entry.originalSize;
        if (names.size >= 10000 || size > 200 * 1024 * 1024 || names.has(entry.name) ||
            /(^|\/)\.\.(\/|$)|^\/|\\|^__proto__$/.test(entry.name)) throw invalid("archive");
        names.add(entry.name);
        return true;
    }});
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const read = (path: string) => {
        if (!files[path] || files[path].length > 16 * 1024 * 1024) throw invalid(path);
        try { return new TextDecoder(encoding(files[path]), { fatal: true }).decode(files[path]); }
        catch { throw invalid(path + " · encodage XML illisible"); }
    };
    if (read("mimetype") !== mime) throw invalid("mimetype");
    if (files["META-INF/signatures.xml"]) throw invalid("signature numérique");
    const enc = "META-INF/encryption.xml";
    if (files[enc]) {
        const methods = elements(xml(read(enc), enc), "EncryptionMethod");
        const fontMethods = ["http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC"];
        if (!methods.length || methods.some(m => !fontMethods.includes(m.getAttribute("Algorithm") || "")))
            throw invalid("contenu chiffré");
    }
    const container = "META-INF/container.xml";
    const roots = elements(xml(read(container), container), "rootfile");
    const content = new Map<string, string>();
    let title = "", source = "", fixed = false;
    const spine = new Set<string>();
    for (const root of roots) {
        const opf = root.getAttribute("full-path") || "";
        const doc = xml(read(opf), opf);
        content.set(opf, "opf");
        title ||= doc.getElementsByTagNameNS(dc, "title")[0]?.textContent?.trim() || "";
        source ||= doc.getElementsByTagNameNS(dc, "language")[0]?.textContent?.trim().toLowerCase().split("-")[0] || "";
        fixed ||= elements(doc, "meta").some(m => m.getAttribute("property") === "rendition:layout" &&
            m.textContent?.trim() === "pre-paginated");
        const items = new Map<string, string>();
        for (const item of elements(doc, "item")) {
            const type = item.getAttribute("media-type");
            if (type !== "application/xhtml+xml" && type !== "application/x-dtbncx+xml") continue;
            const path = relative(opf, item.getAttribute("href") || "");
            items.set(item.getAttribute("id") || "", path);
            content.set(path, type === "application/xhtml+xml" ? "html" : "ncx");
        }
        for (const ref of elements(doc, "itemref")) {
            const path = items.get(ref.getAttribute("idref") || "");
            if (path) spine.add(path);
        }
    }
    if (!spine.size) throw invalid("aucun chapitre XHTML");
    // Manifest order need not match reading order.
    const ordered = [...Array.from(content.keys()).filter(p => !spine.has(p)), ...Array.from(spine)];
    const sections = ordered.map(path => section(path, read(path), content.get(path)!));
    const total = sections.reduce((n, s) => n + s.blocks.length, 0);
    if (!sections.some(s => spine.has(s.path) && s.blocks.length)) throw invalid("aucun texte");
    const cache = new Map<string, string>();
    let lastPair = "";
    let characters = 0;
    for (const section of sections) for (const block of section.blocks) {
        const value = phrase(block);
        characters += value.length;
    }

    async function translate(from: string, target: string, send: Send, progress: Progress, signal: AbortSignal,
        engine = "libretranslate", { chunkSize = 1200, useContext = true, revision = 0 } = {}) {
        const grouped = !!measure && !isNllb(engine) && engine !== "libretranslate" && engine !== "google-scraper" && engine !== "google-cloud";
        const count = bookTokenSizes.includes(chunkSize) ? measure : (s: string) => s.length;
        const plain = engine === "libretranslate" || engine === "google-scraper";
        const pair = JSON.stringify([engine, from, target, chunkSize, useContext, revision]);
        if (lastPair !== pair) cache.clear();
        lastPair = pair;
        let done = 0;
        const review: { path: string }[] = [];
        const output: Zippable = Object.create(null);
        output.mimetype = [files.mimetype, { level: 0 }];
        for (const name of Array.from(names)) if (name !== "mimetype") output[name] = files[name];
        let translatedCharacters = 0;
        let context = "";
        // Only repeated names that the translator already retained verbatim.
        // This set belongs to this single run, never to the user or server.
        const namesInUse = new Set<string>();
        const seen = new Set<string>();
        async function translateText(input: string) {
            if (signal.aborted) throw new DOMException("Annulé", "AbortError");
            const key = plain ? input : JSON.stringify([context, input]);
            if (cache.has(key)) return cache.get(key)!;
            const pieces = grouped ? [input] : bookChunks(input, chunkSize);
            const translated: string[] = [];
            for (const piece of pieces) {
                if (signal.aborted) throw new DOMException("Annulé", "AbortError");
                if (!letters.test(piece)) { translated.push(piece); continue; }
                const recent = (context + translated.join("")).slice(-800);
                const names = Array.from(namesInUse).filter(name => piece.includes(name)).slice(0, 8).join(", ");
                const hint = useContext && !plain && !isNllb(engine) && names ? names.slice(0, 160) + "\n" : "";
                const prior = useContext ? hint + recent.slice(-(800 - hint.length)) : "";
                const partialKey = pieces.length > 1 ? JSON.stringify(["partial", piece, plain ? "" : recent]) : "";
                const value = partialKey && cache.has(partialKey) ? cache.get(partialKey)! :
                    plain ? await send(piece.trim()) : await send(piece.trim(), prior);
                if (signal.aborted) throw new DOMException("Annulé", "AbortError");
                if (!value?.trim()) throw invalid("traduction vide");
                if (partialKey) cache.set(partialKey, value);
                translated.push(piece.replace(piece.trim(), () => value.trim()));
            }
            const result = translated.join("");
            cache.set(key, result);
            return result;
        }
        for (const section of sections) {
            const { path, tokens, blocks, language } = section;
            context = "";
            const copy = tokens.slice();
            if (language.length) copy[language[0]] = target.replace("_", "-");
            if (grouped && count) {
                const output = new Map<number, string>();
                let last = -1;
                for (const items of passages(blocks, chunkSize, count)) {
                    progress(done, total, path);
                    if (await renderPassage(items, translateText, output, signal)) review.push({ path });
                    const ids = Array.from(new Set(items.map(item => item.slot.index)));
                    const recent = ids.map(id => output.get(id)!).join("");
                    if (useContext) context = (context + "\n" + recent).slice(-800);
                    const next = items[items.length - 1].block;
                    done += next - last;
                    last = next;
                }
                output.forEach((value, index) => {
                    copy[index] = xmlEscape(value);
                    translatedCharacters += value.trim().length;
                });
            } else for (const block of blocks) {

                progress(done, total, path);
                const marked = plain ? undefined : await markedBlock(block, translateText, chunkSize);
                const aligned = marked ?? await align(block, translateText);
                const translated = reconstruct(block, aligned.parts);
                if (useContext && !plain && !isNllb(engine)) {
                    for (const word of phrase(block).match(/\p{Lu}\p{Ll}{2,}/gu) || []) {
                        if (!translated.includes(word)) continue;
                        if (seen.has(word) && namesInUse.size < 64) namesInUse.add(word);
                        if (seen.size < 512) seen.add(word);
                    }
                }
                if (useContext) context = (context + "\n" + translated).slice(-800);
                if (aligned.fallback) review.push({ path });
                block.forEach((slot, i) => {
                    const value = slot.text.replace(slot.text.trim(), () => aligned.parts[i]);
                    copy[slot.index] = xmlEscape(value);
                });
                translatedCharacters += translated.length;
                done++;
                if (done % 40 === 0) await new Promise(resolve => setTimeout(resolve, 0));
            }
            const result = copy.join("");
            xml(result, path);
            // Check every original tag, comment, CDATA block and attribute literally.
            if (copy.some((value, i) => tokens[i].startsWith("<") && value !== tokens[i]))
                throw invalid(path + " · balisage modifié");
            output[path] = encodeLike(files[path], result);
        }
        progress(done, total, "");
        if (signal.aborted) throw new DOMException("Annulé", "AbortError");
        const zip = zipSync(output, { level: 2 });
        checkZipDirectory(zip, names.size);
        if (zip[8] !== 0 || zip[28] !== 0 || decoder.decode(zip.slice(30, 38)) !== "mimetype") throw invalid("ordre ZIP");
        return { characters: translatedCharacters, data: new Blob([zip], { type: mime }), fallback: review.length, review };
    }
    const outline = sections.map(({ path, blocks }) => ({ path, count: blocks.length }));
    function breakdown(limit: number, grouped = bookTokenSizes.includes(limit)) {
        const count = bookTokenSizes.includes(limit) ? measure : (s: string) => s.length;
        return sections.map(({ path, blocks }) => ({
            path, count: blocks.length,
            chunks: grouped && count ? passages(blocks, limit, count).length : blocks.reduce((sum, block) => sum + bookChunks(phrase(block), limit).length, 0)
        }));
    }
    return { characters, outline, breakdown, title, source, fixed, total, chapters: spine.size, translate };
}
