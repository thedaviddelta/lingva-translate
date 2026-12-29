import resources from "../pages/api/resources";
import list from "../pages/api/engines";
import { engines } from "@utils/engineSettings";

jest.mock("@utils/engineSettings", () => ({
    ...jest.requireActual("@utils/engineSettings"), engines: jest.fn()
}));
jest.mock("child_process", () => ({
    execFile: (_cmd: string, _args: string[], _opts: object, done: Function) =>
        done(null, { stdout: JSON.stringify({ downloads: true, items: [
            { id: "dict:fr", installed: true, size: 12, protected: true },
            { id: "model:en:de", installed: false, size: 0 }
        ] }) })
}));

const original = process.env;
const token = "test-inventory-admin-only";
beforeEach(() => {
    process.env = { ...original, LINGVA_ADMIN_TOKEN: token, LINGVA_ENABLE_GOOGLE_SCRAPER: "0" };
});
afterEach(() => { process.env = original; });

async function call(handler: typeof list | typeof resources, method: string, password?: string) {
    const res = { setHeader: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn() };
    await handler({ method, headers: { "content-type": "application/json" },
        body: { action: "list", password } } as any, res as any);
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    return res;
}

it("returns only installed entries and public fields on GET", async () => {
    const res = await call(resources, "GET");
    expect(res.json).toHaveBeenCalledWith({ enabled: true, items: [
        { id: "dict:fr", installed: true, size: 12 }
    ] });
});

it("requires a valid admin token for the full catalog", async () => {
    for (const password of [undefined, "wrong"])
        expect((await call(resources, "POST", password)).status).toHaveBeenCalledWith(403);
    const res = await call(resources, "POST", token);
    expect(res.json.mock.calls[0][0].items).toHaveLength(2);
});

it("publishes only configured model names without credentials or endpoints", async () => {
    (engines as jest.Mock).mockReturnValue({
        ollama: { url: "http://internal", key: "secret", model: "configured" },
        custom: { url: "", model: "unavailable" }, lmstudio: { url: "http://internal", model: "" }
    });
    expect((await call(list, "GET")).json).toHaveBeenCalledWith({ ollama: "configured" });
});
