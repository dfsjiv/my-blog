import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { handleRegistrationRequest } from "../functions/lib/registration.mjs";
import { onRequest } from "../functions/api/[[path]].js";

const rootDir = path.resolve(import.meta.dirname, "..");

class D1Statement {
    constructor(database, sql, bindings = []) {
        this.database = database;
        this.sql = sql;
        this.bindings = bindings;
    }
    bind(...bindings) { return new D1Statement(this.database, this.sql, bindings); }
    first() { return this.database.prepare(this.sql).get(...this.bindings) || null; }
    run() {
        const result = this.database.prepare(this.sql).run(...this.bindings);
        return {
            success: true,
            meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) }
        };
    }
}

function createEnvironment() {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec(`
        PRAGMA foreign_keys = ON;
        CREATE TABLE users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            password_salt TEXT NOT NULL,
            role TEXT NOT NULL
        );
        CREATE TABLE sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            token_hash TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id)
        );
        INSERT INTO users (username, password_hash, password_salt, role)
        VALUES ('admin', 'hash', 'salt', 'admin');
    `);
    sqlite.exec(fs.readFileSync(path.join(rootDir, "migrations", "0006_add_invitation_codes.sql"), "utf8"));
    sqlite.exec(fs.readFileSync(path.join(rootDir, "migrations", "0007_add_registration_rate_limits.sql"), "utf8"));
    return {
        sqlite,
        env: { DB: { prepare: (sql) => new D1Statement(sqlite, sql) } }
    };
}

async function addInvitation(sqlite, code) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    sqlite.prepare(`
        INSERT INTO knowledge_invitation_codes
            (code_hash, code_preview, expires_at, created_by)
        VALUES (?, ?, ?, 1)
    `).run(hash, "In****23", new Date(Date.now() + 86400000).toISOString());
}

function jsonResponse(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json" }
    });
}

async function callRegistration(env, pathname, body, ip = "203.0.113.10") {
    const request = new Request(`https://example.test${pathname}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
        body: JSON.stringify(body)
    });
    const response = await handleRegistrationRequest({
        request,
        env,
        url: new URL(request.url),
        jsonResponse
    });
    return { response, data: await response.json() };
}

test("registration verifies and consumes a one-time invitation", async () => {
    const { sqlite, env } = createEnvironment();
    await addInvitation(sqlite, "Invite123");

    const verification = await callRegistration(env, "/api/register/invitation", {
        invitationCode: "Invite123"
    });
    assert.equal(verification.response.status, 200);
    assert.equal(verification.data.valid, true);

    const registration = await callRegistration(env, "/api/register", {
        invitationCode: "Invite123",
        username: "new_user",
        password: "strong-password"
    });
    assert.equal(registration.response.status, 201);
    assert.equal(registration.data.user.role, "user");
    assert.ok(registration.data.sessionToken);
    assert.equal(sqlite.prepare("SELECT role FROM users WHERE username = ?").get("new_user").role, "user");
    assert.ok(sqlite.prepare("SELECT used_at FROM knowledge_invitation_codes").get().used_at);
    assert.notEqual(sqlite.prepare("SELECT token_hash FROM sessions").get().token_hash, registration.data.sessionToken);

    const reused = await callRegistration(env, "/api/register", {
        invitationCode: "Invite123",
        username: "another_user",
        password: "strong-password"
    });
    assert.equal(reused.response.status, 400);
});

test("registration rejects duplicate usernames case-insensitively", async () => {
    const { sqlite, env } = createEnvironment();
    await addInvitation(sqlite, "Second123");
    sqlite.prepare(`
        INSERT INTO users (username, password_hash, password_salt, role)
        VALUES ('Reader', 'hash', 'salt', 'user')
    `).run();
    const result = await callRegistration(env, "/api/register", {
        invitationCode: "Second123",
        username: "reader",
        password: "strong-password"
    });
    assert.equal(result.response.status, 409);
    assert.equal(result.data.message, "该用户名已存在");
});

test("reader shares a revocable identity while main-site clients keep their Bearer sessions", async () => {
    const { sqlite, env } = createEnvironment();
    const main = "https://lilinzheng.top";
    const read = "https://read.lilinzheng.top";
    const call = (path, method, headers, body) => onRequest({
        env, request: new Request(main + path, { method, headers, body: body && JSON.stringify(body) })
    });
    const form = { Origin: main, "Content-Type": "application/json" };
    const credentials = { username: "reader", password: "test-password" };
    await addInvitation(sqlite, "TestReader");
    const registered = await call("/api/register", "POST", form, { ...credentials, invitationCode: "TestReader" });
    assert.equal(registered.status, 201);
    assert.equal(registered.headers.getSetCookie().length, 3);
    const login = await call("/api/login", "POST", form, credentials);
    const { sessionToken } = await login.json();
    assert.ok(sessionToken);
    const [host, shared] = login.headers.getSetCookie();
    assert.match(host, /^__Host-.*; Path=\/; HttpOnly; Secure;/);
    assert.doesNotMatch(host, /Domain=/);
    assert.match(shared, /Domain=\.lilinzheng\.top; Path=\/api\/me; HttpOnly; Secure; SameSite=Lax/);
    assert.ok(!shared.includes(sessionToken));
    const hostCookie = host.split(";")[0];
    const cookie = shared.split(";")[0];
    const restore = { Origin: main, "X-Zhen-Restore": "1" };
    const identity = (origin, value = cookie) => call("/api/me", "GET", { Origin: origin, Cookie: value });

    const me = await identity(read);
    assert.equal(me.headers.get("Access-Control-Allow-Origin"), read);
    assert.equal(me.headers.get("Access-Control-Allow-Credentials"), "true");
    assert.match(me.headers.get("Cache-Control"), /no-store/);
    const info = await me.json();
    assert.equal(info.user.username, "reader");
    assert.equal(info.sessionToken, undefined);
    assert.equal((await identity("https://unknown.lilinzheng.top")).status, 401);
    assert.equal((await identity(read, cookie + "0")).status, 401);
    assert.equal((await call("/api/me", "POST", { ...restore, Origin: read, Cookie: hostCookie })).status, 403);
    assert.equal((await call("/api/me", "POST", { ...restore, Cookie: cookie })).status, 401);
    const restored = await call("/api/me", "POST", { ...restore, Cookie: hostCookie });
    assert.equal((await restored.json()).sessionToken, sessionToken);
    const bearer = { Authorization: "Bearer " + sessionToken };
    assert.equal((await call("/api/me", "GET", bearer)).status, 200);
    const migrated = await call("/api/me", "POST", { ...restore, ...bearer });
    assert.equal(migrated.headers.getSetCookie()[1], shared);
    const logout = await call("/api/logout", "POST", { ...bearer, Origin: main, Cookie: hostCookie });
    assert.equal(logout.status, 200);
    assert.equal(logout.headers.getSetCookie().filter(c => c.includes("1970")).length, 3);
    assert.equal((await identity(read)).status, 401);
    assert.equal((await call("/api/me", "GET", bearer)).status, 401);
});

test("invitation verification locks for two hours after exceeding the limit", async () => {
    const { env } = createEnvironment();
    let result;
    for (let attempt = 0; attempt < 6; attempt += 1) {
        result = await callRegistration(env, "/api/register/invitation", {
            invitationCode: "WrongCode"
        });
    }
    assert.equal(result.response.status, 429);
    assert.ok(result.data.retryAfter > 7000);
});
