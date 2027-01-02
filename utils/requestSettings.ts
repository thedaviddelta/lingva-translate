export async function requestSettings(password: string, action: string, fields = {}) {
    const response = await fetch("/api/settings", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, password, action })
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    return data;
}
