// Bound simultaneous translation requests across all tabs of this page.
// Waiting jobs age into the highest priority to avoid starving a long book.
type Job = { priority: number, since: number, start: () => void };
const waiting: Job[] = [];
let running = 0;

function pump() {
    while (running < 2 && waiting.length) {
        const now = Date.now();
        const score = (job: Job) => Math.max(0, job.priority - Math.floor((now - job.since) / 5000));
        waiting.sort((a, b) => score(a) - score(b) || a.since - b.since);
        waiting.shift()!.start();
    }
}

export function schedule<T>(priority: number, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        function cancel() {
            const index = waiting.indexOf(job);
            if (index >= 0) waiting.splice(index, 1);
            reject(new DOMException("Aborted", "AbortError"));
        }
        const job = { priority, since: Date.now(), start() {
            signal.removeEventListener("abort", cancel);
            running++;
            Promise.resolve().then(work).then(resolve, reject).finally(() => { running--; pump(); });
        } };
        if (signal.aborted) return cancel();
        signal.addEventListener("abort", cancel, { once: true });
        waiting.push(job);
        pump();
    });
}
