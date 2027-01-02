import { mkdtempSync, rmSync, statSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import handler from "../pages/api/settings";
import { engines } from "../utils/engineSettings";

const old = process.env;
const dir = mkdtempSync(join(tmpdir(), "lingva-settings-"));
const password = "admin-for-this-test-only-0000";
const profile = { id: "custom", url: "http://internal:5678/v1", model: "test", key: "private-token" };

beforeAll(() => {
    process.env = { ...old, LINGVA_TRANSLATION_PROVIDER: "libretranslate", LINGVA_SETTINGS_DIR: dir, LINGVA_ADMIN_TOKEN: password, LINGVA_CUSTOM_MODEL: "initial" };
});
afterAll(() => {
    process.env = old;
    rmSync(dir, { recursive: true });
});

async function request(body: object) {
    const res = { setHeader: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn(), end: jest.fn() };
    await handler({ method: "POST", headers: { "content-type": "application/json" }, body: { password, ...body } } as any, res as any);
    return res;
}
it("rejects unauthorized reads and writes", async () => {
    for (const action of ["save", "unlock", "reset", "models", "disable", "server", "saveServer"])
        expect((await request({ ...profile, action, password: "wrong" })).status).toHaveBeenCalledWith(403);
});
it("stores settings privately and never returns keys", async () => {
    const res = await request({ ...profile, action: "save" });
    expect(res.json.mock.calls[0][0].custom.hasKey).toBe(true);
    expect(JSON.stringify(res.json.mock.calls)).not.toContain(profile.key);
    expect(engines().custom.key).toBe(profile.key);
    if (process.platform !== "win32") expect(statSync(join(dir, "engines.json")).mode & 0o777).toBe(0o600);
    await request({ ...profile, action: "save", key: "", model: "next" });
    expect(engines().custom.key).toBe(profile.key);
    await request({ ...profile, action: "save", key: "", url: "http://elsewhere/v1" });
    expect(engines().custom.key).toBe("");
    await request({ id: "custom", action: "disable" });
    expect(engines().custom.url).toBe("http://elsewhere/v1");
    await request({ id: "custom", action: "reset" });
    expect(engines().custom.model).toBe("initial");
});
it.each(["file:///tmp/x", "http://user:pass@server", "https://example.com/?token=secret"])("rejects invalid URLs %s", async url => {
    expect((await request({ ...profile, action: "save", url })).status).toHaveBeenCalledWith(400);
});

it("limits Whisper to the detected CPU allowance and persists the selection", async () => {
    const { availableCpus, saveLimits, limits, validLimits } = await import("../utils/performance");
    const count = availableCpus();
    expect(count).toBeGreaterThanOrEqual(1);
    expect(validLimits({ threads: count + 1, idle: 90 })).toBe(false);
    expect(validLimits({ threads: 0, idle: 90 })).toBe(false);
    expect(validLimits({ threads: count, idle: 90 })).toBe(true);
    saveLimits({ threads: count, idle: 30 });
    expect(limits()).toEqual({ threads: count, idle: 30 });
});

it("validates server limits and only persists known fields", async () => {
    const { saveServer } = await import("../utils/serverSettings");
    const { readFileSync } = await import("fs");
    const values = (await request({ action: "server" })).json.mock.calls[0][0];
    expect(values.LINGVA_DOCUMENT_MIB).toBe(20);
    expect(values).toMatchObject({ LINGVA_AUDIO_MIB: 20, LINGVA_AUDIO_MINUTES: 5 });
    for (const bad of [0, -1, 1.5, 121]) expect(() => saveServer({ ...values, LINGVA_AUDIO_MINUTES: bad })).toThrow();
    for (const bad of [0, -1, 201]) expect(() => saveServer({ ...values, LINGVA_AUDIO_MIB: bad })).toThrow();
    expect(values).not.toHaveProperty("LINGVA_OFFLINE");
    expect(values).not.toHaveProperty("LINGVA_MANUAL_DOWNLOADS");
    expect(values).not.toHaveProperty("LINGVA_ADMIN_TOKEN");
    for (const bad of [0, 201, 2.5, "12", null])
        expect(() => saveServer({ ...values, LINGVA_DOCUMENT_MIB: bad })).toThrow();
    expect(() => saveServer({ ...values, LT_CHAR_LIMIT: 0 })).toThrow();
    expect(() => saveServer({ ...values, LINGVA_PIPER: 2 })).toThrow();
    saveServer({ ...values, LINGVA_DOCUMENT_MIB: 21, LINGVA_ADMIN_TOKEN: password });
    const file = join(dir, "server.json");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ ...values, LINGVA_DOCUMENT_MIB: 21 });
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
});

it("keeps credentials on toggle and protects the last active engine", async () => {
    await request({ ...profile, action: "save" });
    const toggle = (id: string, enabled: boolean) => request({ action: "toggle", id, enabled });
    expect((await request({ action: "toggle", id: "files", enabled: false, password: "wrong" })).status).toHaveBeenCalledWith(403);
    expect((await toggle("custom", false)).json.mock.calls[0][0].custom).toBe(false);
    expect(engines().custom.key).toBe(profile.key);
    expect((await toggle("libretranslate", false)).status).toHaveBeenCalledWith(400);
    expect((await toggle("custom", true)).json.mock.calls[0][0].custom).toBe(true);
    expect((await toggle("libretranslate", false)).json.mock.calls[0][0].libretranslate).toBe(false);
    expect((await toggle("books", false)).json.mock.calls[0][0].books).toBe(false);
    expect((await toggle("constructor", true)).status).toHaveBeenCalledWith(400);
    const flags = (await request({ action: "switches" })).json.mock.calls[0][0];
    expect(flags).toMatchObject({ books: false, files: false, audio: true, custom: true });
    expect((await toggle("files", true)).json.mock.calls[0][0]).toMatchObject({ files: true, books: true });
    expect((await toggle("files", false)).json.mock.calls[0][0]).toMatchObject({ files: false, books: false });
    expect(JSON.stringify(flags)).not.toContain(profile.key);
});
