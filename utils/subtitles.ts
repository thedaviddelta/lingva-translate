export type TimedWord = { text: string, start: number, end: number, join?: boolean };

export function subtitles(words: TimedWord[], format: "srt" | "vtt") {
    const vtt = format === "vtt";
    const stamp = (seconds: number) => new Date(Math.round(seconds * 1000)).toISOString()
        .slice(11, 23).replace(".", vtt ? "." : ",");
    const cues: string[] = [];
    let line = "", start = 0, end = 0;
    function flush() {
        if (!line) return;
        const text = line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        cues.push((vtt ? "" : (cues.length + 1) + "\n") + stamp(start) + " --> " + stamp(end) + "\n" + text);
        line = "";
    }
    for (const word of words) {
        if (word.start - end > 0.8 || word.end - start > 5 || line.length + word.text.length > 72) flush();
        if (!line) start = Math.max(end, word.start);
        end = Math.max(start + 0.001, word.end);
        line += (line && !word.join ? " " : "") + word.text;
        if (/[.!?。！？]$/.test(word.text)) flush();
    }
    flush();
    return (vtt ? "WEBVTT\n\n" : "") + cues.join("\n\n") + "\n";
}
