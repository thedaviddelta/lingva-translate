import { render, screen, waitFor } from "./reactUtils";
import userEvent from "@testing-library/user-event";
import Performance from "../components/Performance";
import PiperSettings from "../components/PiperSettings";

const original = global.fetch;
afterEach(() => { global.fetch = original; });

it("shows every permitted CPU count and saves the chosen value", async () => {
    const user = userEvent.setup();
    const settings = { cores: 12, threads: 4, idle: 90 };
    const api = jest.fn(async (_url: string, options: RequestInit) => ({
        ok: true, json: async () => ({ ...settings, ...JSON.parse(String(options.body)).settings })
    }));
    global.fetch = api as unknown as typeof fetch;
    render(<Performance password="test" />);
    const cpu = await screen.findByRole("combobox", { name: /CPU/ });
    expect(cpu.querySelectorAll("option")).toHaveLength(12);
    await user.selectOptions(cpu, "10");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String(api.mock.calls[1][1].body)).settings).toEqual({ threads: 10, idle: 90 });
});

it("selects a shared Piper speaker without a second download", async () => {
    const user = userEvent.setup();
    const api = jest.fn(async (_url: string, _options: RequestInit) => ({
        ok: true, json: async () => JSON.parse(String(_options.body)).action === "progress" ? null : [0, 1].map(id => ({
            name: "ja_JP-hi_fi_captain-medium:" + id, lang: "ja", male: !!id,
            selected: !id, installed: true, size: 76753841, online: true
        }))
    }));
    global.fetch = api as unknown as typeof fetch;
    render(<PiperSettings password="test" />);
    await user.click(await screen.findByRole("button", { name: "Use" }));
    expect(api.mock.calls.filter(([url]) => url === "/api/voices").map(([, options]) => JSON.parse(String(options.body)))).toContainEqual(
        expect.objectContaining({ action: "select", name: "ja_JP-hi_fi_captain-medium:1" })
    );
});
