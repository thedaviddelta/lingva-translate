import { execFile } from "child_process";
import { createInterface } from "readline";
import { promisify } from "util";

export type Transfer = { phase: "prepare" | "download" | "copy" | "index" | "install", done: number, total: number, rate: number };

// Each API route serializes its own changes. Never forward subprocess logs to the browser.
export function tracker() {
    let current: Transfer | null = null;
    return {
        status: () => current,
        async run(program: string, args: string[], timeout: number) {
            const job = promisify(execFile)(program, args, { timeout, maxBuffer: 8 * 1024 * 1024 });
            if (args[1] !== "install") return job;
            current = { phase: "prepare", done: 0, total: 0, rate: 0 };
            const input = job.child.stderr;
            const lines = input && createInterface({ input });
            lines?.on("line", line => {
                if (!line.startsWith("LINGVA:")) return;
                try {
                    const { phase, done, total, rate } = JSON.parse(line.slice(7));
                    if (["download", "index", "copy", "install"].includes(phase) &&
                        [done, total, rate].every(n => Number.isSafeInteger(n) && n >= 0))
                        current = { phase, done, total, rate };
                } catch { /* Ignore unrelated diagnostics. */ }
            });
            try { return await job; }
            finally { lines?.close(); current = null; }
        }
    };
}
