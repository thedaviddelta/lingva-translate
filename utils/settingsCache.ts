import { readFileSync, statSync } from "fs";

// Writers replace settings atomically. Check identity before reusing parsed data.
export function settingsReader<T extends object>() {
    let last: { version: string, value: T } | undefined;
    return (file: string): T => {
        const stat = statSync(file, { bigint: true });
        const version = [file, stat.ino, stat.mtimeNs, stat.ctimeNs, stat.size].join(":");
        if (last?.version !== version)
            last = { version, value: JSON.parse(readFileSync(file, "utf8")) };
        return { ...last.value };
    };
}
