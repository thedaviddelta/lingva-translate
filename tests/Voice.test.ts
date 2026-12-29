import { punctuate, defaults, preferredModel, speechChunks } from "../utils/voice";
import handler from "../pages/api/transcribe";
import rewrite from "../pages/api/rewrite";

it("keeps numbers and sentence boundaries during punctuation", () => {
    expect(punctuate("prix : 2.50 euros\nça va ?", true)).toBe("Prix : 2.50 euros.\nÇa va ?");
    expect(punctuate("Prix : 2.50 euros.\nÇa va ?", false)).toBe("Prix 2.50 euros\nÇa va");
});

it("prefers accurate dictation and keeps rewriting opt-in", () => {
    expect(defaults).toMatchObject({ style: "off", model: "turbo" });
    expect(preferredModel(["tiny", "small"])).toBe("small");
});

function response() {
    return { setHeader: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn() } as any;
}

it.each([{ model: "../../etc" }, { language: "xx" }, { model: ["tiny", "base"] }])("rejects unknown selection %#", async query => {
    const res = response();
    await handler({ method: "POST", headers: { "content-type": "application/octet-stream" }, query } as any, res);
    expect(res.status).toHaveBeenCalledWith(400);
});

it.each([{ style: "constructor", text: "hello" }, { style: "clear", text: "a".repeat(3001) }])("refuses invalid rewrite %#", async body => {
    const res = response();
    const old = process.env.LINGVA_OLLAMA_URL;
    try {
        process.env.LINGVA_OLLAMA_URL = "http://localhost:11434";
        await rewrite({ method: "POST", body } as any, res);
        expect(res.status).toHaveBeenCalledWith(400);
    } finally {
        if (old) process.env.LINGVA_OLLAMA_URL = old;
        else delete process.env.LINGVA_OLLAMA_URL;
    }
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
