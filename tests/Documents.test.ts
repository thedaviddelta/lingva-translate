import { TextDecoder, TextEncoder } from "util";
import { strToU8, zipSync } from "fflate";
import { checkZipDirectory, textPlan, translatePlan, wordPlan } from "../utils/documents";

Object.assign(global, { TextDecoder, TextEncoder });

it("preserves SRT markup, indexes and timestamps", () => {
    const source = "1\r\n00:00:00,000 --> 00:00:01,000\r\n<i>Hello</i> World\r\n";
    const plan = textPlan(source, "srt");
    expect(plan.segments).toEqual(["Hello", "World"]);
    expect(plan.render(["Bonjour", "Monde"]).preview).toBe(source.replace("Hello", "Bonjour").replace("World", "Monde"));
});

it("preserves VTT notes, voice tags and positioning", () => {
    const source = "WEBVTT\n\nNOTE avoid me\n\nCue name\n00:00.000 --> 00:02.000 align:start\n<v Bob>Welcome!</v>";
    const plan = textPlan(source, "vtt");
    expect(plan.segments).toEqual(["Welcome!"]);
    expect(plan.render(["Bienvenue !"]).preview).toBe(source.replace("Welcome!", "Bienvenue !"));
});

it.each(["vtt", "srt"])("rejects malformed %s", format => {
    expect(() => textPlan("No cue", format)).toThrow();
});

it("deduplicates repeats and reports progress", async () => {
    const send = jest.fn(async () => "Bonjour");
    const progress = jest.fn();
    const result = await translatePlan(textPlan("Hello\nHello\n123"), send, progress);
    expect(result.preview).toEqual("Bonjour\nBonjour\n123");
    expect(send).toHaveBeenCalledTimes(1);
    expect(progress).toHaveBeenLastCalledWith(2, 2);
});

it("bounds long segments without breaking surrogate pairs", async () => {
    const text = "😀a ".repeat(85000) + "end";
    const parts: string[] = [];
    const result = await translatePlan(textPlan(text), async part => { parts.push(part); return part; }, jest.fn());
    expect(result.preview).toEqual(text);
    expect(parts).toHaveLength(3);
    expect(parts.every(part => part.length <= 170000)).toBe(true);
});

it("stops scheduling on cancellation", async () => {
    const send = jest.fn().mockRejectedValue(new Error("cancel"));
    await expect(translatePlan(textPlan("A\nB"), send, jest.fn())).rejects.toThrow("cancel");
    expect(send).toHaveBeenCalledTimes(1);
});

it("reads Word text runs without treating formatting as content", () => {
    const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:r><w:b/><w:t>Hello</w:t></w:r></w:document>';
    const archive = zipSync({ "[Content_Types].xml": strToU8("<Types/>"), "word/document.xml": strToU8(xml) });
    const plan = wordPlan(archive);
    expect(plan.segments).toEqual(["Hello"]);
    expect(plan.render(["Bonjour"]).preview).toBe("Bonjour");
});

it("rejects archives without Word content", () => {
    expect(() => wordPlan(zipSync({ "data": strToU8("wrong") }))).toThrow();
});

it("rejects a ZIP footer with a zeroed directory size", () => {
    const file = zipSync({ "word/document.xml": strToU8("test") });
    checkZipDirectory(file, 1);
    file.fill(0, file.length - 10, file.length - 6);
    expect(() => checkZipDirectory(file, 1)).toThrow();
});

it("keeps a UTF-8 BOM in the exported subtitles only", async () => {
    const plan = textPlan("WEBVTT\r\n\r\n00:00.000 --> 00:01.000\r\nHello", "vtt", true);
    expect(plan.segments).toEqual(["Hello"]);
    const result = plan.render(["Bonjour"]);
    const reader = new FileReader();
    const bytes = await new Promise<Uint8Array>(resolve => {
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.readAsArrayBuffer(result.data);
    });
    expect(Array.from(bytes.slice(0, 3))).toEqual([239, 187, 191]);
    expect(result.preview.startsWith("WEBVTT")).toBe(true);
});
it("never processes a book or an unknown extension as plain text", () => {
    expect(() => textPlan("some text", "epub")).toThrow();
    expect(() => textPlan("some text", "pdf")).toThrow();
});

it("accepts documents above the old cap and checks UTF-8 bytes", () => {
    expect(textPlan("a".repeat(500001)).segments[0]).toHaveLength(500001);
    const atLimit = "é".repeat(10 * 1024 * 1024);
    expect(() => textPlan(atLimit)).not.toThrow();
    expect(() => textPlan(atLimit + "a")).toThrow(/20 Mio/);
});

it.each([600, 1200, 20000])("bounds each passage at %i UTF-16 units", async limit => {
    const text = "a".repeat(limit - 1) + "😀word " + "b".repeat(limit);
    const send = jest.fn(async (part: string) => part);
    const result = await translatePlan(textPlan(text), send, jest.fn(), limit);
    expect(result.preview).toBe(text);
    expect(send.mock.calls.every(([part]) => part.length <= limit)).toBe(true);
    expect(send.mock.calls[1][0]).toContain("😀");
});

it("uses the configured LibreTranslate and document budgets independently", async () => {
    const original = process.env;
    try {
        process.env = { ...original, LT_CHAR_LIMIT: "2500", LINGVA_DOCUMENT_MIB: "1" };
        const limits = await import("../utils/limits");
        jest.isolateModules(() => {
            const configured: typeof limits = require("../utils/limits");
            const docs: typeof import("../utils/documents") = require("../utils/documents");
            expect(configured.textLimit("libretranslate")).toBe(2500);
            expect(configured.passageLimit("libretranslate")).toBe(2500);
            expect(configured.passageLimit("ollama")).toBe(1200);
            expect(configured.passageLimit("google-scraper")).toBe(600);
            expect(configured.splitPassages("a".repeat(5001), configured.DOCUMENT_PASSAGE_LIMIT).map(s => s.length))
                .toEqual([2500, 2500, 1]);
            expect(() => docs.textPlan("é".repeat(524288))).not.toThrow();
            expect(() => docs.textPlan("é".repeat(524289))).toThrow(/1 Mio/);
        });
    } finally {
        process.env = original;
    }
});

it("handles dense TXT files without storing per-line formatting tokens", async () => {
    const block = "  Hi\t\r\nHi\n123\r\n";
    const plan = textPlan(block.repeat(80000) + "End");
    expect(plan.segments).toEqual(["Hi", "End"]);
    const progress = jest.fn();
    const result = await translatePlan(plan, async s => s === "Hi" ? "Salut" : "Fin", progress);
    expect(result.preview).toBe(block.replace(/Hi/g, "Salut").repeat(80000) + "Fin");
    expect(progress).toHaveBeenLastCalledWith(160001, 160001);
});

it("limits the number of distinct TXT segments", () => {
    expect(() => textPlan(Array.from({ length: 500001 }, (_, i) => "x" + i).join("\n"))).toThrow(/fragments/);
});

it("checks actual UTF-8 bytes including JSON overhead", async () => {
    const { requestTooLarge, REQUEST_BYTES } = await import("../utils/limits");
    const payload = "é".repeat(REQUEST_BYTES / 2);
    expect(requestTooLarge(payload)).toBe(false);
    expect(requestTooLarge(JSON.stringify({ query: payload }))).toBe(true);
});

it("translates individual segments in order, resumes completed passages and rejects missing output", async () => {
    const cache = new Map<string, string>();
    const plan = textPlan("One\r\nTwo\nOne");
    const send = jest.fn(async (value: string) => value.toUpperCase());
    const options = { cache };
    const first = await translatePlan(plan, send, jest.fn(), 500, options);
    expect(first.preview).toBe("ONE\r\nTWO\nONE");
    await translatePlan(plan, send, jest.fn(), 500, options);
    expect(send.mock.calls).toEqual([["One"], ["Two"]]);
    await expect(translatePlan(plan, async () => "", jest.fn(), 500)).rejects.toThrow();
});

it("translates a complete styled Word sentence without losing its spaces", async () => {
    const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p>' +
        '<w:r><w:t>Please turn </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>off</w:t></w:r>' +
        '<w:r><w:t> the light.</w:t></w:r></w:p></w:document>';
    const plan = wordPlan(zipSync({ "[Content_Types].xml": strToU8("<Types/>"), "word/document.xml": strToU8(xml) }));
    const send = jest.fn(async () => "Veuillez éteindre la lumière.");
    const result = await translatePlan(plan, send, jest.fn());
    expect(send.mock.calls).toEqual([["Please turn off the light."]]);
    expect(result.preview).toBe("Veuillez éteindre la lumière.");
    expect(result.review).toBe(1);
});

it("uses the preceding translation for repeated lines and isolates resume contexts", async () => {
    const plan = textPlan("One\nTwo\nOne", "txt", false, true);
    const send = jest.fn(async (value: string) => value.toUpperCase());
    const options = { contextual: true, cache: new Map<string, string>() };
    await translatePlan(plan, send, jest.fn(), 500, options);
    expect(send.mock.calls).toEqual([["One", ""], ["Two", "\nONE"], ["One", "\nONE\nTWO"]]);
    await translatePlan(plan, send, jest.fn(), 500, options);
    expect(send).toHaveBeenCalledTimes(3);
});
