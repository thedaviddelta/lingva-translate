/** @jest-environment node */
import { EventEmitter } from "events";
import { Readable } from "stream";
import sharp from "sharp";
import image, { picture } from "../pages/api/image";
import { isOmni } from "../utils/indexOmni";

const original = global.fetch;
const env = process.env;
const model = "qwen3.6-35b-a3b-custom-index-translate-omni-35b";
const request = jest.fn();
beforeEach(() => {
    process.env = { ...env, LINGVA_CUSTOM_MODEL: model, LINGVA_CUSTOM_URL: "http://localhost:18500/v1" };
    global.fetch = request.mockReset();
});
afterEach(() => { global.fetch = original; process.env = env; });

const sample = () => sharp({ create: { width: 2500, height: 100, channels: 3, background: "yellow" } });
async function send(bytes: Buffer, engine = "custom") {
    const req = Object.assign(Readable.from([bytes]), { method: "POST",
        query: { engine, source: "auto", target: "fr" }, headers: { "content-type": "application/octet-stream" } });
    const res = Object.assign(new EventEmitter(), { setHeader: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn() });
    await image(req as any, res as any);
    return res;
}
it.each(["png", "jpeg", "webp"] as const)("normalizes %s without retaining metadata", async type => {
    const data = await sample().withMetadata().toFormat(type).toBuffer();
    const meta = await sharp(await picture(data)).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(2048);
    expect(meta.exif).toBeUndefined();
});
it("rejects unconfigured engines and invalid data before inference", async () => {
    expect(isOmni("ollama", model)).toBe(false);
    expect(isOmni("lmstudio", "Index-Translate-Omni-35B")).toBe(true);
    expect((await send(Buffer.from("<svg/>"))).status).toHaveBeenCalledWith(400);
    expect((await send(Buffer.from("x"), "lmstudio")).status).toHaveBeenCalledWith(403);
    expect(request).not.toHaveBeenCalled();
});
it.each([["Bonjour", "stop", 200], ["[NO_TEXT]", "stop", 422], ["test", "length", 502]])(
    "handles %s without sending the image to another service", async (content, finish_reason, status) => {
        request.mockResolvedValue({ ok: true, json: async () => ({ choices: [{ finish_reason, message: { content } }] }) });
        const res = await send(await sample().png().toBuffer());
        expect(request).toHaveBeenCalledTimes(1);
        const [url, options] = request.mock.calls[0];
        expect(url).toBe("http://localhost:18500/v1/chat/completions");
        expect(JSON.parse(options.body).messages[0].content[0].image_url.url).toMatch(/^data:image\/png;base64,/);
        if (status === 200) expect(res.json).toHaveBeenCalledWith({ translation: content });
        else expect(res.status).toHaveBeenCalledWith(status);
    });
