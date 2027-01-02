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
