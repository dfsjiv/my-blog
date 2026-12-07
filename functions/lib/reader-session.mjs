export const MAIN_ORIGIN = "https://lilinzheng.top";
export const READ_ORIGIN = "https://read.lilinzheng.top";

const MAIN_COOKIE = "__Host-zhen_session";
const READ_COOKIE = "__Secure-zhen_reader";
const readerScope = new TextEncoder().encode("zhen/read-identity/v1");

function cookieValue(request, name) {
    const prefix = name + "=";
    const matches = (request.headers.get("Cookie") || "").split(";")
        .map(part => part.trim()).filter(part => part.startsWith(prefix));
    return matches.length === 1 ? matches[0].slice(prefix.length) : null;
}

export function mainSession(request) {
    return cookieValue(request, MAIN_COOKIE);
}

async function readerKey(hash) {
    return crypto.subtle.importKey("raw", new TextEncoder().encode(hash),
        { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

function appendCookies(response, token, reader, expires) {
    const attrs = "; HttpOnly; Secure; SameSite=Lax; Expires=" + expires.toUTCString();
    response.headers.append("Set-Cookie", MAIN_COOKIE + "=" + token + "; Path=/" + attrs);
    response.headers.append("Set-Cookie", READ_COOKIE + "=" + reader + "; Domain=.lilinzheng.top; Path=/api/me" + attrs);
    // This non-secret flag lets anonymous visitors skip a blocking identity check.
    response.headers.append("Set-Cookie", "__Host-zhen_signed_in=" + (token ? "1" : "") +
        "; Path=/; Secure; SameSite=Lax; Expires=" + expires.toUTCString());
    return response;
}

export function expireSessionCookies(response) {
    return appendCookies(response, "", "", new Date(0));
}

export async function issueSessionCookies(request, response, token, env) {
    if (new URL(request.url).origin !== MAIN_ORIGIN) return response;
    // Other origins and older non-browser clients retain the Bearer-only flow.
    if (request.headers.get("Origin") !== MAIN_ORIGIN) return response;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    const session = await env.DB.prepare(
        "SELECT rowid AS session_id, token_hash, expires_at FROM sessions WHERE token_hash = ?"
    ).bind(hash).first();
    if (!session) return response;
    const signature = await crypto.subtle.sign("HMAC", await readerKey(session.token_hash), readerScope);
    const proof = Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, "0")).join("");
    return appendCookies(response, token, session.session_id + "." + proof, new Date(session.expires_at));
}

// This proof can identify a reader but cannot be used as a main-site Bearer token.
export async function readerIdentity(request, env) {
    const match = /^(\d{1,16})\.([0-9a-f]{64})$/.exec(cookieValue(request, READ_COOKIE) || "");
    if (!match) return null;
    const session = await env.DB.prepare(`
        SELECT u.id, u.username, u.role, s.expires_at, s.token_hash
        FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.rowid = ? AND s.expires_at > ?
    `).bind(match[1], new Date().toISOString()).first();
    if (!session) return null;
    const signature = Uint8Array.from(match[2].match(/../g), hex => parseInt(hex, 16));
    return await crypto.subtle.verify("HMAC", await readerKey(session.token_hash), signature, readerScope)
        ? session : null;
}
