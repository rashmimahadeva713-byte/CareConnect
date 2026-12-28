const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { validateEnvironment } = require("../config/environment");

const serverPath = path.join(__dirname, "..", "server.js");
let testDirectory;
let databasePath;
let baseUrl;
let backendProcess;
let backendOutput = "";

function wait(milliseconds) {
    return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function getAvailablePort() {
    return new Promise((resolve, reject) => {
        const listener = net.createServer();
        listener.once("error", reject);
        listener.listen(0, "127.0.0.1", () => {
            const { port } = listener.address();
            listener.close(error => {
                if (error) {
                    reject(error);
                    return;
                }
                resolve(port);
            });
        });
    });
}

function startBackend(extraEnv = {}) {
    backendOutput = "";
    backendProcess = spawn(process.execPath, [serverPath], {
        cwd: path.join(__dirname, "..", ".."),
        env: {
            ...process.env,
            PORT: baseUrl.split(":").pop(),
            DATABASE_PATH: databasePath,
            UPLOAD_DIR: path.join(testDirectory, "uploads"),
            SESSION_SECRET: "careconnect-isolated-test-session-secret-32-chars",
            SESSION_COOKIE_SECURE: "false",
            SESSION_COOKIE_SAME_SITE: "lax",
            SESSION_COOKIE_MAX_AGE_MS: "3600000",
            TRUST_PROXY: "0",
            CLIENT_ORIGINS: "http://localhost:5173",
            NODE_ENV: "test",
            ...extraEnv
        },
        stdio: ["ignore", "pipe", "pipe"]
    });
    backendProcess.stdout.on("data", chunk => {
        backendOutput += chunk.toString();
    });
    backendProcess.stderr.on("data", chunk => {
        backendOutput += chunk.toString();
    });
    return backendProcess;
}

async function waitForBackend() {
    for (let attempt = 0; attempt < 50; attempt += 1) {
        if (backendProcess.exitCode !== null) {
            throw new Error(`Test backend exited early:\n${backendOutput}`);
        }
        try {
            const response = await fetch(`${baseUrl}/api/health`, {
                signal: AbortSignal.timeout(1000)
            });
            if (response.ok) {
                return;
            }
        } catch {
            await wait(100);
        }
    }
    throw new Error(`Test backend did not become ready:\n${backendOutput}`);
}

async function stopBackend() {
    if (!backendProcess || backendProcess.exitCode !== null) {
        return;
    }
    backendProcess.kill("SIGTERM");
    await new Promise(resolve => backendProcess.once("exit", resolve));
}

async function request(endpoint, { method = "GET", body, cookie, origin } = {}) {
    const response = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: {
            ...(origin ? { Origin: origin } : {}),
            ...(body ? { "Content-Type": "application/json" } : {}),
            ...(cookie ? { Cookie: cookie } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10000)
    });
    let result = null;
    try {
        result = await response.json();
    } catch {
        result = null;
    }
    return { response, result };
}

before(async () => {
    testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "careconnect-foundation-test-"));
    databasePath = path.join(testDirectory, "foundation.db");
    baseUrl = `http://127.0.0.1:${await getAvailablePort()}`;
});

after(async () => {
    await stopBackend();
    if (testDirectory && fs.existsSync(testDirectory)) {
        fs.rmSync(testDirectory, { recursive: true, force: true });
    }
});

test("production environment rejects missing and unsafe configuration", () => {
    assert.throws(
        () => validateEnvironment({
            NODE_ENV: "production",
            PORT: "3001"
        }),
        /SESSION_SECRET/
    );
    assert.throws(
        () => validateEnvironment({
            NODE_ENV: "production",
            SESSION_SECRET: "x".repeat(32),
            CLIENT_ORIGINS: "http://frontend.example.test",
            TRUST_PROXY: "1",
            SESSION_COOKIE_SECURE: "true"
        }),
        /HTTPS/
    );
});

test("health endpoint reports application and database availability", async () => {
    await startBackend();
    await waitForBackend();

    const health = await request("/api/health");
    assert.equal(health.response.status, 200);
    assert.deepEqual(health.result, {
        status: "ok",
        database: "ok"
    });
    await stopBackend();
});

test("CORS allows configured origins and rejects unconfigured origins", async () => {
    await startBackend();
    await waitForBackend();

    const allowed = await request("/api/register", {
        method: "POST",
        origin: "http://localhost:5173",
        body: {
            name: "Origin Test",
            email: `origin-${crypto.randomUUID()}@example.test`,
            password: "IsolatedTestPassword123!",
            role: "Individual"
        }
    });
    assert.equal(allowed.response.status, 201);

    const rejected = await request("/api/register", {
        method: "POST",
        origin: "https://unapproved.example.test",
        body: {
            name: "Rejected Origin",
            email: `rejected-${crypto.randomUUID()}@example.test`,
            password: "IsolatedTestPassword123!",
            role: "Individual"
        }
    });
    assert.equal(rejected.response.status, 403);

    await stopBackend();
});

test("login session survives a backend restart with the same SQLite database", async () => {
    await startBackend();
    await waitForBackend();

    const email = `restart-${crypto.randomUUID()}@example.test`;
    const password = "IsolatedRestartPassword123!";
    const registration = await request("/api/register", {
        method: "POST",
        origin: "http://localhost:5173",
        body: {
            name: "Restart Test",
            email,
            password,
            role: "Individual"
        }
    });
    assert.equal(registration.response.status, 201);

    const login = await request("/api/login", {
        method: "POST",
        origin: "http://localhost:5173",
        body: { email, password }
    });
    assert.equal(login.response.status, 200);
    const cookie = login.response.headers.get("set-cookie")?.split(";", 1)[0];
    assert.ok(cookie);
    assert.match(login.response.headers.get("set-cookie"), /HttpOnly/i);
    assert.match(login.response.headers.get("set-cookie"), /SameSite=Lax/i);

    await stopBackend();
    await startBackend();
    await waitForBackend();

    const session = await request("/api/session", {
        cookie,
        origin: "http://localhost:5173"
    });
    assert.equal(session.response.status, 200);
    assert.equal(session.result.user.email, email);
    await stopBackend();
});
