import { TextDecoder, TextEncoder } from "util";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { epubPlan, bookChunks } from "../utils/epub";

Object.assign(global, { TextDecoder, TextEncoder });
const path = "OPS/Ch/part one.xhtml";
const stylesheet = "p {font-family: 'Test'; margin: 0 2em}";
const ncx = '<ncx><docAuthor><text>Author</text></docAuthor><navLabel><text>Book</text></navLabel></ncx>';
const opf = '<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Book</dc:title><dc:language>en</dc:language></metadata>' +
    '<manifest><item id="a" media-type="application/xhtml+xml" href="./Ch/part%20one.xhtml"/>' +
    '<item id="b" media-type="application/x-dtbncx+xml" href="toc.ncx"/></manifest>' +
    '<spine><itemref idref="a"/></spine></package>';
const content = (body: string) => '<?xml version="1.0"?>\r\n<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml">' +
    '<head><title>Book</title><style>body{ color: blue }</style></head><body>' + body + '</body></html>';

function book(body: string, extra: Record<string, Uint8Array> = {}) {
    return zipSync({
        "mimetype": [strToU8("application/epub+zip"), { level: 0 }],
        "META-INF/container.xml": strToU8('<container><rootfiles><rootfile full-path="OPS/package.opf"/></rootfiles></container>'),
        "OPS/package.opf": strToU8(opf), "OPS/toc.ncx": strToU8(ncx), "OPS/theme.css": strToU8(stylesheet),
        "OPS/cover.png": new Uint8Array([0, 7, 255]), "OPS/type.woff": new Uint8Array([1, 200]),
        [path]: strToU8(content(body)), ...extra
    });
}

async function unpack(data: Blob) {
    const bytes = await new Promise<Uint8Array>(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.readAsArrayBuffer(data);
    });
    expect(strFromU8(bytes.slice(30, 38))).toBe("mimetype");
    expect(bytes[8]).toBe(0);
    expect(bytes[28]).toBe(0);
    return unzipSync(bytes);
}

const signal = () => new AbortController().signal;
it("keeps literal XML tags and attributes, translates a complete paragraph and preserves unrelated bytes", async () => {
    const body = "<!-- origin --><p id='p' title='a > b'>The <em class='accent'>blue house</em> is here.</p>" +
        '<pre>raw</pre><script>window.test=1</script><div translate="no">Ignore</div>' +
        '<a href="#p"><sup>1</sup></a><code>x = 3</code><svg><text>Caption</text></svg>';
    const plan = epubPlan(book(body));
    expect(plan.source).toBe("en");
    expect(plan.chapters).toBe(1);
    const translations: Record<string,string> = { Book: "Livre", "The blue house is here.": "La maison bleue est ici.", "blue house": "maison bleue" };
    const handler = jest.fn(async (value: string) => translations[value]);
    const result = await plan.translate("en", "fr", handler, jest.fn(), signal());
    expect(result.fallback).toBe(0);
    expect(handler).toHaveBeenCalledTimes(3);
    const files = await unpack(result.data);
    expect(strFromU8(files[path])).toBe(content(body.replace("The ", "La ").replace("blue house", "maison bleue")
        .replace("is here.", "est ici.")).replace("Book", "Livre"));
    expect(strFromU8(files["OPS/package.opf"])).toBe(opf.replace("Book", "Livre").replace(">en<", ">fr<"));
    expect(strFromU8(files["OPS/toc.ncx"])).toBe(ncx.replace("Book", "Livre"));
    expect(strFromU8(files["OPS/theme.css"])).toBe(stylesheet);
    expect(Array.from(files["OPS/cover.png"])).toEqual([0, 7, 255]);
    expect(Array.from(files["OPS/type.woff"])).toEqual([1, 200]);
});

it("escapes returned markup and preserves link boundaries when a phrase moves", async () => {
    const plan = epubPlan(book('<p>Hello <a href="x">world</a></p>'));
    const output = await plan.translate("en", "fr", async s => s === "Hello" ? "Bon & <jour>" : "Monde", jest.fn(), signal());
    expect(output.fallback).toBe(1);
    expect(strFromU8((await unpack(output.data))[path])).toContain('Bon &amp; &lt;jour&gt; <a href="x">Monde</a>');
});

it("retains a drop cap on a whole translated word", async () => {
    const plan = epubPlan(book('<p><span class="cap">H</span>ello</p>'));
    const output = await plan.translate("en", "fr", async s => s === "Hello" ? "Bonjour" : s, jest.fn(), signal());
    expect(strFromU8((await unpack(output.data))[path])).toContain('<span class="cap">B</span>onjour');
});

it("resumes successful blocks only, clearing cached text when the pair changes", async () => {
    const plan = epubPlan(book("<p>First</p><p>Second</p>"));
    const stop = new AbortController();
    const send = jest.fn(async s => { if (s === "Second") stop.abort(); return s; });
    await expect(plan.translate("en", "fr", send, jest.fn(), stop.signal)).rejects.toThrow();
    const next = jest.fn(async s => s);
    await plan.translate("en", "fr", next, jest.fn(), signal());
    expect(next.mock.calls).toEqual([["Second"]]);
    await plan.translate("fr", "en", next, jest.fn(), signal());
    expect(next).toHaveBeenCalledTimes(4);
});

it.each(["META-INF/signatures.xml", "META-INF/encryption.xml", "../invalid", "mimetype", "OPS/package.opf"])
("rejects invalid or protected resources (%s)", name => {
    expect(() => epubPlan(book("<p>Book</p>", { [name]: strToU8("<bad/>") }))).toThrow();
});

it("rejects broken XML and missing chapters", () => {
    expect(() => epubPlan(book("<p>broken"))).toThrow();
    expect(() => epubPlan(book("text", { "OPS/package.opf": strToU8(opf.replace("one.xhtml", "gone.xhtml")) }))).toThrow();
});

it("keeps grammatical agreement across formatting using exact context", async () => {
    const plan = epubPlan(book("<p>The garden is <strong>very beautiful</strong> in summer.</p>"));
    const map: Record<string, string> = {
        "The garden is very beautiful in summer.": "Le jardin est très beau en été.",
        "The garden is": "Le jardin est", "very beautiful": "très belle", "in summer.": "En été."
    };
    const value = await plan.translate("en", "fr", async s => map[s] || s, jest.fn(), signal());
    expect(value.fallback).toBe(0);
    expect(strFromU8((await unpack(value.data))[path])).toContain("<strong>très beau</strong>");
});

it("preserves the layout flag, font obfuscation and internal links", async () => {
    const encryption = '<encryption><EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/></encryption>';
    const plan = epubPlan(book('<p><a href="#n">Note</a> <i>Today</i></p>', {
        "META-INF/encryption.xml": strToU8(encryption),
        "OPS/package.opf": strToU8(opf.replace("<metadata>", '<metadata><meta property="rendition:layout">pre-paginated</meta>'))
    }));
    expect(plan.fixed).toBe(true);
    const result = await plan.translate("en", "fr", async s => s === "Today" ? "Aujourd’hui" : s, jest.fn(), signal());
    const files = await unpack(result.data);
    expect(strFromU8(files[path])).toContain('<a href="#n">Note</a> <i>Aujourd’hui</i>');
    expect(strFromU8(files["META-INF/encryption.xml"])).toBe(encryption);
});

it.each(["utf-16le", "utf-16be"])("keeps the byte order and markup of %s chapters", async encoding => {
    const original = content("<p>House</p>").replace('version="1.0"', 'version="1.0" encoding="UTF-16"');
    const data = Buffer.from("\uFEFF" + original, "utf16le");
    if (encoding === "utf-16be") data.swap16();
    const plan = epubPlan(book("", { [path]: data }));
    const result = await plan.translate("en", "fr", async s => s === "House" ? "Maison" : s, jest.fn(), signal());
    const bytes = (await unpack(result.data))[path];
    expect(Array.from(bytes.slice(0, 2))).toEqual(Array.from(data.slice(0, 2)));
    expect(new TextDecoder(encoding).decode(bytes)).toEqual(original.replace("House", "Maison"));
});

it("keeps context inside each section and isolates cached translations by engine", async () => {
    const plan = epubPlan(book("<p>First line.</p><p>Second line.</p>"));
    const send = jest.fn(async (value: string, context?: string) => value === "First line." ? "Première ligne." : value);
    await plan.translate("en", "fr", send, jest.fn(), signal(), "ollama");
    expect(send).toHaveBeenCalledWith("Second line.", expect.stringContaining("Première ligne."));
    const count = send.mock.calls.length;
    await plan.translate("en", "fr", send, jest.fn(), signal(), "ollama");
    expect(send.mock.calls).toHaveLength(count);
    await plan.translate("en", "fr", send, jest.fn(), signal(), "custom");
    expect(send.mock.calls).toHaveLength(count * 2);
    expect(plan.outline.some(item => item.path === path && item.count >= 2)).toBe(true);
});

it("splits long passages at sentence boundaries without discarding text", () => {
    const sentence = "The garden was quiet. ".repeat(45).trim();
    const text = sentence + " " + "A".repeat(900) + ".";
    const pieces = bookChunks(text);
    expect(pieces[0]).toBe(sentence);
    expect(pieces.join("")).toBe(text);
});

it("preserves the article of the complete sentence around an emphasized noun", async () => {
    const plan = epubPlan(book("<p>He lives in a <em>blue house</em> near the river.</p>"));
    const result = await plan.translate("en", "fr", async text => {
        if (text.startsWith("He lives")) return "Il habite une maison bleue près du fleuve.";
        return text === "blue house" ? "La maison bleue" : text;
    }, jest.fn(), signal(), "ollama");
    expect(strFromU8((await unpack(result.data))[path])).toContain("Il habite une <em>maison bleue</em> près du fleuve.");
    expect(result.fallback).toBe(0);
});

it("respects the selected book limit and does not leak context after it is disabled", async () => {
    const text = "A".repeat(1500);
    for (const limit of [600, 900, 1200]) {
        const parts = bookChunks(text, limit);
        expect(parts.join("")).toBe(text);
        expect(parts[0]).toHaveLength(limit);
    }
    const plan = epubPlan(book("<p>First line.</p><p>" + text + "</p>"));
    const send = jest.fn(async (value: string, context?: string) => value);
    await plan.translate("en", "fr", send, jest.fn(), signal(), "ollama");
    send.mockClear();
    await plan.translate("en", "fr", send, jest.fn(), signal(), "ollama", { chunkSize: 600, useContext: false });
    expect(send.mock.calls.length).toBeGreaterThan(2);
    for (const [part, context] of send.mock.calls) {
        expect(part.length).toBeLessThanOrEqual(600);
        expect(context).toBe("");
    }
});

it("uses ordered placeholders for multiple styles without exposing the original markup", async () => {
    const plan = epubPlan(book('<p>The <em class="tone">blue</em> sky is <b>bright</b>.</p>'));
    const requests: string[] = [];
    const result = await plan.translate("en", "fr", async text => {
        requests.push(text);
        if (text === "The blue sky is bright") return "Le bleu du ciel est lumineux";
        return text.includes("[[T1]]") ? "Le [[T1]]bleu[[T2]] du ciel est [[T3]]lumineux" : text;
    }, jest.fn(), signal(), "ollama");
    expect(requests.some(t => t.includes("[[T1]]"))).toBe(true);
    expect(requests.join(" ")).not.toContain("class=");
    expect(strFromU8((await unpack(result.data))[path])).toContain('<p>Le <em class="tone">bleu</em> du ciel est <b>lumineux</b>.</p>');
});

it.each(["A [[T1]]B", "A [[T2]] B [[T1]] C [[T3]] D", "A [[T1]] B [[T1]] C [[T3]] D"])(
    "discards invalid markers and recovers original tag positions for %s", async bad => {
        const plan = epubPlan(book("<p>My <i>blue</i> house is <b>here</b>.</p>"));
        const translations: Record<string, string> = { "My blue house is here": "Ma maison bleue est ici", blue: "bleue", here: "ici" };
        const result = await plan.translate("en", "fr", async text =>
            text.includes("[[") ? bad : translations[text] || text, jest.fn(), signal(), "ollama");
        const xml = strFromU8((await unpack(result.data))[path]);
        expect(xml).not.toContain("[[");
        expect(xml).toContain("<p>Ma maison <i>bleue</i> est <b>ici</b>.</p>");
    });

it("counts the real subdivisions of long paragraphs for each section", () => {
    const plan = epubPlan(book("<p>" + "Z".repeat(1150) + "</p>"));
    const chapter = (size: number) => plan.breakdown(size).find(item => item.path === path)!;
    expect(chapter(600).chunks).toBe(chapter(1200).chunks + 1);
});

it("uses the unmarked sentence for agreement, keeping emphasis and the original final period", async () => {
    const plan = epubPlan(book("<p>The <em>blue house</em> is near the <strong>river</strong>.</p>"));
    const result = await plan.translate("en", "fr", async text => {
        if (text.includes("[[T1]]")) return "Le [[T1]]maison bleue[[T2]] est proche de [[T3]]rivière";
        if (text.startsWith("The blue house")) return "La maison bleue est près du fleuve.";
        return text;
    }, jest.fn(), signal(), "ollama");
    expect(strFromU8((await unpack(result.data))[path])).toContain("<p>La <em>maison bleue</em> est près du <strong>fleuve</strong>.</p>");
    expect(result.review).toHaveLength(1);
});

it("recovers a whole translated sentence after an empty marker and an unmatched synonym", async () => {
    const plan = epubPlan(book("<p>The <em>blue house</em> is near the <strong>river</strong>.</p>"));
    const map: Record<string, string> = {
        "The blue house is near the river": "La maison bleue est près du fleuve.",
        "The": "Le", "blue house": "maison bleue", "is near the": "est proche de", "river": "rivière"
    };
    const result = await plan.translate("en", "fr", async text =>
        text.includes("[[T1]]") ? "La maison bleue [[T1]][[T2]] est près de la [[T3]]rivière." : map[text] || text,
    jest.fn(), signal(), "ollama");
    expect(strFromU8((await unpack(result.data))[path])).toContain("<p>La <em>maison bleue</em> est près du <strong>fleuve</strong>.</p>");
});

it("counts the entire book without building previews and excludes markup", async () => {
    const plan = epubPlan(book("<p>" + "Garden ".repeat(1000) + "</p>"));
    expect(plan).not.toHaveProperty("original");
    expect(plan.characters).toBeGreaterThan(6900);
    const result = await plan.translate("en", "fr", async s => s.replace(/Garden/g, "Potager"), jest.fn(), signal());
    expect(result).not.toHaveProperty("preview");
    expect(result.characters).toBeGreaterThan(plan.characters);
});

it("does not reuse EPUB passages after changing models on the same engine", async () => {
    const plan = epubPlan(book("<p>Hello</p>"));
    const send = jest.fn(async (value: string) => value === "Hello" ? "Bonjour" : value);
    await plan.translate("en", "fr", send, jest.fn(), signal(), "ollama");
    send.mockImplementation(async value => value === "Hello" ? "Salut" : value);
    const output = await plan.translate("en", "fr", send, jest.fn(), signal(), "ollama", { revision: 1 });
    expect(strFromU8((await unpack(output.data))[path])).toContain("Salut");
});

it("groups paragraphs with local markers and preserves the exact XHTML", async () => {
    const body = '<p>Wait <em class="tone"><b>here</b></em> please.</p><p>Thank you.</p><code>skip</code>';
    const plan = epubPlan(book(body), s => s.length);
    const send = jest.fn(async (value: string) => value.replace("Wait", "Attendez").replace("here", "ici")
        .replace("please", "merci").replace("Thank you", "Merci"));
    const result = await plan.translate("en", "fr", send, jest.fn(), signal(), "custom", { chunkSize: 450 });
    expect(send.mock.calls.some(([s]) => s.includes("Wait") && s.includes("Thank you"))).toBe(true);
    expect(send.mock.calls.every(([s]) => !s.includes("class="))).toBe(true);
    expect(strFromU8((await unpack(result.data))[path])).toContain(
        '<p>Attendez <em class="tone"><b>ici</b></em> merci.</p><p>Merci.</p><code>skip</code>');
});

it("keeps oversized sentences whole across inline tags, preserving spaces on reassembly", async () => {
    const first = "Dr. Jones " + "waited ".repeat(80) + "here.";
    const body = "<p>" + first + "  He <b>left</b> early.</p>";
    const plan = epubPlan(book(body), s => s.length);
    const send = jest.fn(async (value: string) => value);
    const result = await plan.translate("en", "fr", send, jest.fn(), signal(), "custom", { chunkSize: 450 });
    expect(send.mock.calls.some(([s]) => s === first)).toBe(true);
    expect(strFromU8((await unpack(result.data))[path])).toContain(body);
});

it("retries paragraphs separately when the API rejects corrupted markers", async () => {
    const plan = epubPlan(book("<p>First.</p><p>Second.</p>"), s => s.length);
    const result = await plan.translate("en", "fr", async value => {
        if (value.includes("[[")) throw Error("EPUB_MARKERS");
        return value.replace("First", "Premier").replace("Second", "Deuxième");
    }, jest.fn(), signal(), "custom", { chunkSize: 450 });
    expect(strFromU8((await unpack(result.data))[path])).toContain("<p>Premier.</p><p>Deuxième.</p>");
    expect(result.fallback).toBe(1);
});
