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
    process.env = { ...old, LINGVA_SETTINGS_DIR: dir, LINGVA_ADMIN_TOKEN: password, LINGVA_CUSTOM_MODEL: "initial" };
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
    for (const action of ["save", "unlock", "reset", "models", "disable"])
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
    expect(engines().custom.url).toBe("");
    await request({ id: "custom", action: "reset" });
    expect(engines().custom.model).toBe("initial");
});
it.each(["file:///tmp/x", "http://user:pass@server", "https://example.com/?token=secret"])("rejects invalid URLs %s", async url => {
    expect((await request({ ...profile, action: "save", url })).status).toHaveBeenCalledWith(400);
});
