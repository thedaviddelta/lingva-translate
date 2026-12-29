import { speechExcerpt } from "../utils/speechExcerpt";
import speech from "../pages/api/speech";
import { getPronunciationAudio } from "../utils/speech";

jest.mock("../utils/speech", () => ({ getPronunciationAudio: jest.fn() }));

const original = process.env;
beforeEach(() => {
    process.env = { ...original, LINGVA_AUDIO_MODE: "local", LINGVA_ENABLE_LEGACY_AUDIO: "false" };
    jest.clearAllMocks();
});
afterEach(() => { process.env = original; });

async function post(text: string) {
    const res = { setHeader: jest.fn(), status: jest.fn().mockReturnThis(), end: jest.fn(), send: jest.fn() };
    await speech({ method: "POST", headers: { "content-type": "application/json" }, body: { lang: "fr", text } } as any, res as any);
    return res;
}

test("limits the excerpt by code point and prefers whole words", () => {
    expect(speechExcerpt("😀".repeat(201))).toBe("😀".repeat(200));
    expect(speechExcerpt("Bonjour " + "x".repeat(200))).toBe("Bonjour");
});

test.each(["off", "legacy"])("rejects local playback in %s mode", async mode => {
    process.env.LINGVA_AUDIO_MODE = mode;
    expect((await post("Bonjour")).status).toHaveBeenCalledWith(403);
    expect(getPronunciationAudio).not.toHaveBeenCalled();
});

test("rejects oversized speech and serves a private binary clip", async () => {
    expect((await post("x".repeat(201))).status).toHaveBeenCalledWith(400);
    (getPronunciationAudio as jest.Mock).mockResolvedValueOnce([1, 2]);
    const res = await post("Bonjour");
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(res.send).toHaveBeenCalledWith(Buffer.from([1, 2]));
});
