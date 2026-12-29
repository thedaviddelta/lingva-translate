import { limits } from "./performance";
import { spawn, ChildProcessWithoutNullStreams } from "child_process";
import path from "path";

let child: ChildProcessWithoutNullStreams | undefined;
let loaded = "";
let idle: ReturnType<typeof setTimeout> | undefined;
let tail = Promise.resolve();
let pending = 0;

function release() {
    clearTimeout(idle);
    child?.kill();
    child = undefined;
    loaded = "";
}

function recognize(model: string, language: string, data: Buffer, signal: AbortSignal) {
    signal.throwIfAborted();
    clearTimeout(idle);
    const { threads, idle: seconds } = limits();
    const key = model + ":" + threads;
    if (!child || loaded !== key || child.exitCode !== null || child.signalCode !== null) {
        release();
        loaded = key;
        child = spawn(process.env.LINGVA_WHISPER_PYTHON || "python3",
            [path.join(process.cwd(), "scripts", "transcribe.py"), model, "--worker"], {
                windowsHide: true, env: { ...process.env, HF_HUB_OFFLINE: "1", PYTHONUTF8: "1",
                    LINGVA_WHISPER_THREADS: String(threads), OPENBLAS_NUM_THREADS: "1", OMP_WAIT_POLICY: "PASSIVE" }
            });
        child.stderr.resume();
        child.stdout.setEncoding("utf8");
        child.stdin.on("error", () => {});
    }
    const worker = child;
    return new Promise<string>((resolve, reject) => {
        let output = "";
        const timer = setTimeout(fail, 180000);
        function cleanup() {
            clearTimeout(timer);
            signal.removeEventListener("abort", fail);
            worker.stdout.off("data", receive);
            worker.off("error", fail);
            worker.off("close", fail);
            worker.stdin.off("error", fail);
        }
        function fail() {
            cleanup();
            release();
            reject(new Error("Transcription unavailable"));
        }
        function receive(chunk: string) {
            output += chunk;
            if (output.length > 1024 * 1024) return fail();
            if (!output.endsWith("\n")) return;
            cleanup();
            idle = setTimeout(release, Math.min(900, Math.max(0, seconds)) * 1000);
            idle.unref();
            resolve(output);
        }
        worker.once("error", fail);
        worker.once("close", fail);
        worker.stdin.once("error", fail);
        worker.stdout.on("data", receive);
        signal.addEventListener("abort", fail, { once: true });
        worker.stdin.write(language + " " + data.length + "\n");
        worker.stdin.write(data);
    });
}

// One model and at most two waiting requests. Reserve a slot before reading the body.
export function reserveSpeech() {
    if (pending >= 3) return false;
    pending++;
    return true;
}

export function finishSpeech() {
    pending--;
}

export function enqueueSpeech(model: string, language: string, data: Buffer, signal: AbortSignal) {
    const job = tail.then(() => recognize(model, language, data, signal));
    tail = job.then(() => {}, () => {});
    return job;
}
