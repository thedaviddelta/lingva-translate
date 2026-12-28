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
    const text = "😀a ".repeat(10000) + "end";
    const parts: string[] = [];
    const result = await translatePlan(textPlan(text), async part => { parts.push(part); return part; }, jest.fn());
    expect(result.preview).toEqual(text);
    expect(parts.length).toBeGreaterThan(10);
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

it.each(["txt", "srt", "vtt"])("checks the decoded %s character limit before translation", format => {
    const header = format === "txt" ? "" : format === "srt"
        ? "1\n00:00:01,000 --> 00:00:02,000\n" : "WEBVTT\n\n00:01.000 --> 00:02.000\n";
    const value = (header + "Hello").padEnd(500000, "a");
    expect(() => textPlan(value, format)).not.toThrow();
    expect(() => textPlan(value + "a", format)).toThrow(/500,000/);
});
