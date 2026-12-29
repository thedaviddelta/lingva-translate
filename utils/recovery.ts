// Optional browser-only recovery. No source, context, profile or glossary in storage.
const store = "passages";
let database: Promise<IDBDatabase> | undefined;
function open() {
    if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("lingva-incomplete-v1", 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore(store).createIndex("expires", "expires");
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
    });
    return database;
}

async function transaction<T>(mode: IDBTransactionMode, apply: (table: IDBObjectStore) => IDBRequest<T>) {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const request = apply(tx.objectStore(store));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
    });
}

async function digest(bytes: ArrayBuffer) {
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, b => b.toString(16).padStart(2, "0")).join("");
}

export function forgetUnfinished() {
    return transaction("readwrite", table => table.clear());
}

export async function recover(file: File | undefined, pair: string, signal: AbortSignal) {
    if (!file) return;
    signal.throwIfAborted();
    const prefix = await digest(await file.arrayBuffer()) + ":" + pair + ":";
    const range = IDBKeyRange.bound(prefix, prefix + "~");
    await transaction("readwrite", table => {
        const cursor = table.index("expires").openKeyCursor(IDBKeyRange.upperBound(Date.now()));
        cursor.onsuccess = () => {
            if (!cursor.result) return;
            table.delete(cursor.result.primaryKey);
            cursor.result.continue();
        };
        return cursor;
    });
    return {
        async passage(input: string, context: string, send: () => Promise<string>): Promise<string> {
            const key = prefix + await digest(new TextEncoder().encode(JSON.stringify([input, context])).buffer);
            const saved = await transaction("readonly", table => table.get(key));
            signal.throwIfAborted();
            if (saved?.expires > Date.now() && typeof saved.output === "string" && saved.output.trim())
                return saved.output;
            const output = await send();
            signal.throwIfAborted();
            if (output?.trim()) await transaction("readwrite", table => table.put({
                output, expires: Date.now() + 86400000
            }, key));
            return output;
        },
        clear: () => transaction("readwrite", table => table.delete(range))
    };
}
