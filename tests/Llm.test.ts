import { generate } from "../utils/llm";

const request = jest.fn();
const original = global.fetch;
const env = process.env;
beforeEach(() => {
    global.fetch = request;
    process.env = { ...env, LINGVA_CUSTOM_URL: "http://localhost:9000/v1/", LINGVA_CUSTOM_KEY: "test-key",
        LINGVA_CUSTOM_MODEL: "local", LINGVA_LMSTUDIO_URL: "http://localhost:1234/v1", LINGVA_LMSTUDIO_MODEL: "studio",
        LINGVA_OLLAMA_URL: "http://localhost:11434" };
    request.mockReset();
});
afterEach(() => { global.fetch = original; process.env = env; });
const translate = (engine: string) => generate(engine, "Hello", "en", "fr", "Pierre", new AbortController().signal);
it.each(["custom", "lmstudio"])("uses the configured compatible endpoint for %s", async engine => {
    request.mockResolvedValue({ ok: true, json: async () => ({ choices: [{ finish_reason: "stop", message: { content: "Bonjour" } }] }) });
    expect(await translate(engine)).toBe("Bonjour");
    const [url, options] = request.mock.calls[0];
    expect(url).toBe("http://localhost:" + (engine === "custom" ? 9000 : 1234) + "/v1/chat/completions");
    expect(options.headers.Authorization).toBe(engine === "custom" ? "Bearer test-key" : undefined);
    expect(options.redirect).toBe("error");
    expect(JSON.parse(options.body).messages[0].content).toContain("Pierre");
});
it("rejects unconfigured addresses and truncated output", async () => {
    await expect(translate("http://localhost")).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValue({ ok: true, json: async () => ({ done: true, done_reason: "length", response: "Bon" }) });
    await expect(translate("ollama")).rejects.toThrow();
});

it.each(["custom", "lmstudio", "ollama"])("retries a truncated passage only on the same %s engine", async engine => {
    const reply = (reason: string, value: string) => request.mockResolvedValueOnce({ ok: true, json: async () =>
        engine === "ollama" ? { done: true, done_reason: reason, response: value }
            : { choices: [{ finish_reason: reason, message: { content: value } }] } });
    reply("length", "Partial");
    reply("stop", "Première partie.");
    reply("stop", "Deuxième partie.");
    const input = "Hello ".repeat(48).trim();
    const result = await generate(engine, input, "en", "fr", "", new AbortController().signal);
    expect(result).toBe("Première partie. Deuxième partie.");
    expect(request).toHaveBeenCalledTimes(3);
    expect(new Set(request.mock.calls.map(([url]) => url)).size).toBe(1);
    expect(request.mock.calls[2][1].body).toContain("Première partie.");
});
