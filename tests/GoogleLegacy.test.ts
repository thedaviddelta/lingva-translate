import request from "lingva-scraper/dist/utils/request";
import { googleResponse } from "../utils/googleLegacy";

jest.mock("lingva-scraper/dist/utils/request", () => ({
    __esModule: true, default: jest.fn(), Endpoint: { INFO: "info" }
}));

const transport = request as jest.Mock;
const original = process.env;
function response() {
    return { status: jest.fn().mockReturnThis(), json: jest.fn() } as any;
}
beforeEach(() => {
    process.env = { ...original, LINGVA_ENABLE_GOOGLE_SCRAPER: "1", LINGVA_TRANSLATION_PROVIDER: "libretranslate" };
    transport.mockReset();
});
afterEach(() => { process.env = original; });

it("requires both opt-in on the server and explicit confirmation", async () => {
    const res = response();
    await googleResponse(res, "en", "fr", "Hello", false);
    expect(res.status).toHaveBeenCalledWith(403);
    delete process.env.LINGVA_ENABLE_GOOGLE_SCRAPER;
    await googleResponse(res, "en", "fr", "Hello", true);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(transport).not.toHaveBeenCalled();
});
it("uses the historical Lingva transport without switching the process provider", async () => {
    const res = response();
    const send = jest.fn((_params: { body: string }) => ({ promise: Promise.resolve({ data: rpc([["Bonjour & salut"]]) }) }));
    transport.mockReturnValue({ with: send });
    await googleResponse(res, "auto", "fr", "  Hello & hi!  ", true);
    expect(transport).toHaveBeenCalledWith("info");
    const body = send.mock.calls[0][0].body;
    const frame = JSON.parse(decodeURIComponent(body.slice(6)))[0][0];
    expect(frame[0]).toBe("MkEWBc");
    expect(JSON.parse(frame[1])).toEqual([["Hello & hi!", "auto", "fr", true], [null]]);
    expect(res.json).toHaveBeenCalledWith({ translation: "  Bonjour & salut  ", info: null, audio: {} });
    expect(process.env.LINGVA_TRANSLATION_PROVIDER).toBe("libretranslate");
});
it.each([403, 429, 502])("stops at the first rejection and does not echo the query (%i)", async status => {
    const res = response();
    transport.mockReturnValue({ with: () => ({ promise: Promise.reject({ response: { status } }) }) });
    await googleResponse(res, "en", "fr", "secret ".repeat(200), true);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(res.json.mock.calls)).not.toContain("secret");
});
it("rejects a response without a translation", async () => {
    const res = response();
    transport.mockReturnValue({ with: () => ({ promise: Promise.resolve({ data: "<html>Unavailable</html>" }) }) });
    await googleResponse(res, "en", "fr", "Hello", true);
    expect(res.status).toHaveBeenCalledWith(502);
});

function rpc(parts: unknown[]) {
    const data = [null, [[[null, null, null, null, null, parts]]]];
    return ")]}'\n\n123\n" + JSON.stringify([["wrb.fr", "MkEWBc", JSON.stringify(data)]]);
}
it("joins translated sentences and keeps line breaks", async () => {
    const res = response();
    const data = rpc([["Bonjour !"], ["Ça va ?", null, true], ["\nOui."]]);
    transport.mockReturnValue({ with: () => ({ promise: Promise.resolve({ data }) }) });
    await googleResponse(res, "en", "fr", "Hi! How are you?\nYes.", true);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ translation: "Bonjour ! Ça va ?\nOui." }));
});
it("never exports a partial translation for a malformed sentence", async () => {
    const res = response();
    const data = rpc([["Bonjour"], [null]]);
    transport.mockReturnValue({ with: () => ({ promise: Promise.resolve({ data }) }) });
    await googleResponse(res, "en", "fr", "Hi. How are you?", true);
    expect(res.status).toHaveBeenCalledWith(502);
});
