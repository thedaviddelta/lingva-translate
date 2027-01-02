import list from "../pages/api/engines";
import { engines } from "@utils/engineSettings";

jest.mock("@utils/engineSettings", () => ({ engines: jest.fn() }));

it("publishes only configured model names without credentials or endpoints", async () => {
    (engines as jest.Mock).mockReturnValue({
        ollama: { url: "http://internal", key: "secret", model: "configured" },
        custom: { url: "", model: "unavailable" }, lmstudio: { url: "http://internal", model: "" }
    });
    const res = { setHeader: jest.fn(), json: jest.fn() };
    await list({ method: "GET" } as any, res as any);
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ ollama: "configured" }));
    expect(Object.keys(res.json.mock.calls[0][0])).not.toContain("custom");
    expect(Object.keys(res.json.mock.calls[0][0])).not.toContain("lmstudio");
});
