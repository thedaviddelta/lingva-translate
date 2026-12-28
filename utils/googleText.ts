import { LangCode, mapGoogleCode } from "lingva-scraper";
import request, { Endpoint } from "lingva-scraper/dist/utils/request";

// Lingva's information RPC already returns the translated sentences. Use it
// directly instead of requesting the mobile HTML page as a second step.
function translatedText(data: unknown): string {
    if (typeof data !== "string") throw Error();
    for (const line of data.split("\n")) {
        if (!line.trimStart().startsWith("[[")) continue;
        const rows = JSON.parse(line);
        const row = rows.find((item: unknown[]) => item?.[0] === "wrb.fr" && item[1] === "MkEWBc");
        if (!row) continue;
        const groups = JSON.parse(row[2])?.[1]?.[0];
        if (!Array.isArray(groups) || !groups.length) throw Error();
        return groups.map(group => {
            const parts = group?.[5];
            if (!Array.isArray(parts) || !parts.length) throw Error();
            return parts.map((part, index) => {
                if (typeof part?.[0] !== "string" || !part[0].length) throw Error();
                return (index && part[2] === true ? " " : "") + part[0];
            }).join("");
        }).join("\n");
    }
    throw Error();
}

export async function googleText(source: LangCode<"source">, target: LangCode<"target">, query: string) {
    const args = JSON.stringify([[query, mapGoogleCode(source), mapGoogleCode(target), true], [null]]);
    const body = "f.req=" + encodeURIComponent(JSON.stringify([[["MkEWBc", args, null, "generic"]]]));
    const { data } = await request(Endpoint.INFO).with({ body }).promise;
    return translatedText(data).trim();
}
