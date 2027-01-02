import { schedule } from "../utils/scheduler";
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

it("resumes paused work and releases a paused job on cancellation", async () => {
    const { result } = renderHook(() => useFileJob("pair"));
    for (const cancel of [false, true]) {
        const job = new AbortController();
        act(() => result.current.togglePause());
        const waiting = result.current.checkpoint(job.signal);
        expect(result.current.paused).toBe(true);
        if (cancel) {
            job.abort();
            await expect(waiting).rejects.toThrow();
        } else {
            act(() => result.current.togglePause());
            await expect(waiting).resolves.toBeUndefined();
        }
    }
});

it("serves waiting interactive requests before books and drops cancelled work", async () => {
    const signal = new AbortController().signal;
    const stop = new AbortController();
    const order: number[] = [];
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const first = schedule(2, signal, () => pending);
    const second = schedule(2, signal, () => pending);
    const book = schedule(3, signal, async () => order.push(3));
    const text = schedule(0, signal, async () => order.push(0));
    const cancelled = schedule(0, stop.signal, async () => order.push(9));
    stop.abort();
    await expect(cancelled).rejects.toThrow();
    release();
    await Promise.all([first, second, book, text]);
    expect(order).toEqual([0, 3]);
});
