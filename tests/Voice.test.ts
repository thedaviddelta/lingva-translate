import { punctuate, presets } from "../utils/voice";
import handler from "../pages/api/transcribe";
import rewrite from "../pages/api/rewrite";

it("keeps numbers and sentence boundaries during punctuation", () => {
    expect(punctuate("prix : 2.50 euros\nça va ?", true)).toBe("Prix : 2.50 euros.\nÇa va ?");
    expect(punctuate("Prix : 2.50 euros.\nÇa va ?", false)).toBe("Prix 2.50 euros\nÇa va");
});

it("keeps rewriting and translation opt-in", () => {
    expect(presets["Verbatim dictation"]).toMatchObject({ style: "off", translate: false });
    expect(presets["Email"].style).toBe("formal");
    expect(presets["Notes"].style).toBe("concise");
    expect(presets["Subtitles"].punctuation).toBe(false);
    expect(presets["Translation"].translate).toBe(true);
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
