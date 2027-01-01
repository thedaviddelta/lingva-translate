import { spawn, ChildProcessWithoutNullStreams } from "child_process";
import { existsSync } from "fs";
import path from "path";

export function qwenAvailable() {
    const dir = process.env.LINGVA_QWEN_MODEL;
    return !!dir && !!process.env.LINGVA_QWEN_PYTHON && existsSync(process.env.LINGVA_QWEN_PYTHON) &&
        ["config.json", "model.safetensors", "speech_tokenizer/config.json"].every(f => existsSync(path.join(dir, f)));
}

let child: ChildProcessWithoutNullStreams | undefined;
let timer: ReturnType<typeof setTimeout>;
let tail = Promise.resolve();
let pending = 0;

function release() {
    clearTimeout(timer);
    child?.kill();
    child = undefined;
}

function synthesize(lang: string, text: string, speaker: string, signal: AbortSignal) {
    signal.throwIfAborted();
    clearTimeout(timer);
    if (!child || child.exitCode !== null || child.signalCode !== null) {
        child = spawn(process.env.LINGVA_QWEN_PYTHON!, ["-u", path.resolve("scripts/qwen_speech.py")], {
            windowsHide: true, env: { ...process.env, PYTHONUTF8: "1", HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1" }
        });
        child.stderr.resume();
        child.stdout.setEncoding("utf8");
        child.stdin.on("error", () => {});
    }
    const worker = child;
    return new Promise<Buffer>((resolve, reject) => {
        let data = "";
        function cleanup() {
            clearTimeout(timer);
            worker.stdout.off("data", receive);
            worker.off("error", fail);
            worker.off("close", fail);
            signal.removeEventListener("abort", fail);
        }
        function fail() {
            cleanup();
            release();
            reject(Error("Qwen3-TTS unavailable"));
        }
        function receive(chunk: string) {
            data += chunk;
            if (data.length > 3 * 1024 * 1024) return fail();
            if (!data.endsWith("\n")) return;
            const audio = Buffer.from(data.trim(), "base64");
            if (audio.length < 128) return fail();
            cleanup();
            timer = setTimeout(release, 90000);
            timer.unref();
            resolve(audio);
        }
        timer = setTimeout(fail, 300000);
        worker.once("error", fail);
        worker.once("close", fail);
        signal.addEventListener("abort", fail, { once: true });
        worker.stdout.on("data", receive);
        worker.stdin.write(JSON.stringify({ lang, text, speaker }) + "\n");
    });
}

export function qwenSpeech(lang: string, text: string, speaker: string, signal: AbortSignal) {
    if (!qwenAvailable() || pending >= 3) return Promise.reject(Error("Unavailable"));
    pending++;
    const job = tail.then(() => synthesize(lang, text, speaker, signal));
    tail = job.then(() => {}, () => {}).finally(() => { pending--; });
    return job;
}
