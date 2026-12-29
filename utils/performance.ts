import { readFileSync, renameSync, writeFileSync } from "fs";
import os from "os";
import path from "path";

export type Limits = { threads: number; idle: number; auto?: boolean };
const file = () => path.join(process.env.LINGVA_SETTINGS_DIR || "/home/libretranslate/.local", "performance.json");
export function availableCpus() {
    const count = (os as typeof os & { availableParallelism?: () => number }).availableParallelism?.() || os.cpus().length || 1;
    try {
        const [quota, period] = readFileSync("/sys/fs/cgroup/cpu.max", "utf8").trim().split(/\s+/).map(Number);
        if (quota > 0 && period > 0) return Math.max(1, Math.min(count, Math.ceil(quota / period)));
    } catch { /* No cgroup v2 limit on this host. */ }
    return count;
}
export function validLimits(x: Limits) {
    return x && Number.isInteger(x.threads) && x.threads >= 1 && x.threads <= availableCpus() &&
        Number.isInteger(x.idle) && x.idle >= 0 && x.idle <= 900;
}
export function limits(): Limits {
    try {
        const value = JSON.parse(readFileSync(file(), "utf8"));
        if (value.auto === true) value.threads = availableCpus();
        if (validLimits(value)) return value;
    } catch { /* An unconfigured server uses conservative limits. */ }
    return { threads: availableCpus(), idle: 90, auto: true };
}
export function saveLimits({ threads, idle, auto }: Limits) {
    const dest = file();
    writeFileSync(dest + ".tmp", JSON.stringify({ threads, idle, ...(auto === true && { auto }) }), { mode: 0o600 });
    renameSync(dest + ".tmp", dest);
}
