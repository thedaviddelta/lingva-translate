import { dictationClock, punctuate, defaults, preferredModel, speechChunks } from "../utils/voice";
import handler from "../pages/api/transcribe";

it("uses the detected dictation language and preserves full-width punctuation", () => {
    expect(punctuate("明日です。", true, "ja")).toBe("明日です。");
    expect(punctuate("明日です", true, "ja")).toBe("明日です。");
    expect(punctuate("明天出发\n几点？\n好！", true, "zh")).toBe("明天出发。\n几点？\n好！");
    expect(punctuate("好，明天见。", false, "zh")).toBe("好明天见");
    expect(punctuate("안녕하세요", true, "ko")).toBe("안녕하세요.");
});

it("keeps numbers and sentence boundaries during punctuation", () => {
    expect(punctuate("prix : 2.50 euros\nça va ?", true)).toBe("Prix : 2.50 euros.\nÇa va ?");
    expect(punctuate("Prix : 2.50 euros.\nÇa va ?", false)).toBe("Prix 2.50 euros\nÇa va");
});

it("prefers accurate dictation without rewriting", () => {
    expect(defaults).toMatchObject({ model: "turbo" });
    expect(defaults).not.toHaveProperty("style");
    expect(preferredModel(["tinyasr"])).toBe("tinyasr");
    expect(preferredModel(["tinyasr", "turbo"])).toBe("turbo");
});

function response() {
    return { setHeader: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn() } as any;
}

it.each([{ model: "tiny" }, { model: "base" }, { model: "small" }, { model: "../../etc" }, { language: "xx" }, { model: ["tiny", "base"] }])("rejects unknown selection %#", async query => {
    const res = response();
    await handler({ method: "POST", headers: { "content-type": "application/octet-stream" }, query } as any, res);
    expect(res.status).toHaveBeenCalledWith(400);
});


it("exports full speech across request and emoji boundaries", () => {
    const input = "a".repeat(199) + "😀" + "b".repeat(300);
    const parts = Array.from(speechChunks(input));
    expect(parts.join("")).toBe(input);
    expect(parts.every(part => part.length <= 200 && !part.endsWith("\ud83d"))).toBe(true);
});

it("bounds the queue before accepting another recording", () => {
    const { reserveSpeech, finishSpeech } = require("../utils/whisperWorker");
    expect([reserveSpeech(), reserveSpeech(), reserveSpeech(), reserveSpeech()]).toEqual([true, true, true, false]);
    for (let i = 0; i < 3; i++) finishSpeech();
});

describe("live dictation timing", () => {
    it("preserves the silence timer across previews and segment boundaries", () => {
        const step = dictationClock();
        expect(step(6000, false, true, true)).toBeUndefined();
        step(6100, true, true, true);
        expect(step(6200, true, true, true)).toBeUndefined();
        expect(step(6699, false, true, true)).toBeUndefined();
        expect(step(6700, false, true, true)).toBe("segment");
        expect(step(7000, true, true, true)).toBeUndefined();
        expect(step(9000, true, true, true)).toBe("preview");
        expect(step(9500, false, true, true)).toBe("segment");
        step(10100, true, true, true);
        expect(step(10600, false, true, true)).toBe("segment");
        expect(step(15100, false, true, true)).toBeUndefined();
        expect(step(15101, false, true, true)).toBe("stop");
    });
    it("allows independent auto stop and live modes", () => {
        for (const live of [true, false]) {
            const step = dictationClock();
            step(100, true, live, !live);
            step(200, true, live, !live);
            expect(step(700, false, live, !live)).toBe(live ? "segment" : undefined);
            expect(step(5300, false, live, !live)).toBe(live ? undefined : "stop");
        }
    });
});

it("selects TinyASR when no Whisper model is present", () => {
    expect(preferredModel(["tinyasr"])).toBe("tinyasr");
});

it("retains word times across pauses in SRT and WebVTT", async () => {
    const { subtitles } = await import("../utils/subtitles");
    const words = [{ start: 0.125, end: 1, text: "Bonjour." }, { start: 65, end: 66.52, text: "A & B" }];
    expect(subtitles(words, "srt")).toBe("1\n00:00:00,125 --> 00:00:01,000\nBonjour.\n\n2\n00:01:05,000 --> 00:01:06,520\nA &amp; B\n");
    expect(subtitles(words, "vtt")).toContain("WEBVTT\n\n00:00:00.125 --> 00:00:01.000");
});

it("starts playback before the final request and retains all MP3 bytes", async () => {
    const { progressiveSpeech } = await import("../utils/voice");
    const previous = { fetch: global.fetch, create: URL.createObjectURL, revoke: URL.revokeObjectURL, Audio };
    const events: string[] = [];
    let finish!: () => void;
    try {
        URL.createObjectURL = jest.fn(() => "blob:test");
        URL.revokeObjectURL = jest.fn();
        global.Audio = class {
            onended?: () => void;
            pause() {}
            async play() { events.push("play"); this.onended?.(); }
        } as unknown as typeof Audio;
        let calls = 0;
        global.fetch = jest.fn(async () => {
            if (++calls === 2) await new Promise<void>(resolve => { finish = resolve; });
            return { ok: true, headers: { get: () => "audio/mpeg" }, blob: async () => new Blob(["abc"]) };
        }) as unknown as typeof fetch;
        const result = progressiveSpeech("a".repeat(220), "fr", new AbortController().signal, () => {});
        await new Promise(resolve => setTimeout(resolve, 10));
        expect(events).toEqual(["play"]);
        finish();
        expect((await result).size).toBe(6);
        expect(events).toEqual(["play", "play"]);
        expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    } finally {
        global.fetch = previous.fetch;
        URL.createObjectURL = previous.create;
        URL.revokeObjectURL = previous.revoke;
        global.Audio = previous.Audio;
    }
});
