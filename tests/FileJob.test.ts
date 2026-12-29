import { act, renderHook } from "@testing-library/react";
import { useFileJob } from "../hooks/useFileJob";

it.each([true, false])("changes engine during a job dependent on the language pair: %s", async dependent => {
    const { result, rerender, unmount } = renderHook((pair: string) => useFileJob(pair), { initialProps: "local" });
    let finish!: () => void;
    let job!: Promise<void>;
    act(() => {
        job = result.current.run("Test", () => new Promise(resolve => { finish = resolve; }), dependent);
    });
    const signal = result.current.active.current!.signal;
    rerender("ollama");
    expect(signal.aborted).toBe(dependent);
    unmount();
    expect(signal.aborted).toBe(true);
    finish();
    await job;
});
