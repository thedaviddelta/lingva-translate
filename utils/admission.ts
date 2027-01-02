import type { NextApiRequest, NextApiResponse } from "next";

type Bucket = { start: number, hits: number, active: number };
const clients = new Map<string, Bucket>();

// Use the socket peer only. A forwarded address is not trustworthy by default.
export function admit(req: NextApiRequest, res: NextApiResponse) {
    const peer = req.socket?.remoteAddress;
    if (!peer || req.method === "OPTIONS") return true;
    res.setHeader("Cache-Control", "private, no-store");
    const now = Date.now();
    const bucket = clients.get(peer) || { start: now, hits: 0, active: 0 };
    if (now - bucket.start >= 60000) {
        bucket.start = now;
        bucket.hits = 0;
    }
    if (clients.size >= 4096) {
        for (const [id, value] of Array.from(clients))
            if (!value.active && now - value.start >= 60000) clients.delete(id);
    }
    if (bucket.active >= 24 || bucket.hits >= 1200 || (!clients.has(peer) && clients.size >= 4096)) {
        res.setHeader("Retry-After", String(Math.max(1, Math.ceil((bucket.start + 60000 - now) / 1000))));
        res.status(429).json({ error: "Trop de requêtes. Réessayez dans quelques instants." });
        return false;
    }
    clients.set(peer, bucket);
    bucket.hits++;
    bucket.active++;
    const release = () => {
        res.removeListener("finish", release);
        res.removeListener("close", release);
        bucket.active--;
    };
    res.once("finish", release);
    res.once("close", release);
    return true;
}
