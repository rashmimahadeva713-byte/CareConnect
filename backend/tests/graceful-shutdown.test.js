const { EventEmitter } = require("node:events");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Database = require("better-sqlite3");
const SQLiteSessionStore = require("../services/sqlite-session-store");
const {
    createGracefulShutdown,
    registerShutdownSignals
} = require("../services/graceful-shutdown");

function createTemporaryDatabase() {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "careconnect-shutdown-test-"));
    const db = new Database(path.join(directory, "test.db"));
    db.exec(`
        CREATE TABLE sessions (
            sid TEXT PRIMARY KEY,
            sess TEXT NOT NULL,
            expires_at INTEGER NOT NULL
        )
    `);
    return {
        db,
        cleanup() {
            if (db.open) {
                db.close();
            }
            fs.rmSync(directory, { recursive: true, force: true });
        }
    };
}

function listen(server) {
    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            server.removeListener("error", reject);
            resolve(server.address());
        });
    });
}

test("shutdown waits for active HTTP requests and closes resources in order once", async () => {
    const temporary = createTemporaryDatabase();
    const { db } = temporary;
    const store = new SQLiteSessionStore(db, { cleanupIntervalMs: 10 });
    const order = [];
    let requestStarted;
    const started = new Promise(resolve => {
        requestStarted = resolve;
    });
    let finishRequest;
    let serverCloseCalls = 0;
    const server = http.createServer((_req, res) => {
        startedRequest();
        finishRequest = () => res.end("finished");
    });
    function startedRequest() {
        order.push("request-started");
        requestStarted();
    }

    const nativeClose = server.close.bind(server);
    server.close = callback => {
        serverCloseCalls += 1;
        return nativeClose(callback);
    };
    server.on("close", () => order.push("server-stopped"));

    const sessionStore = {
        close() {
            order.push("session-store-closed");
            store.close();
        }
    };
    const database = {
        close() {
            order.push("database-closed");
            db.close();
        }
    };
    const signals = new EventEmitter();
    const logger = { info() {}, error() {} };
    const shutdown = createGracefulShutdown({
        server,
        sessionStore,
        db: database,
        logger
    });
    registerShutdownSignals(shutdown, signals, logger);

    try {
        const address = await listen(server);
        const responsePromise = fetch(`http://127.0.0.1:${address.port}/slow`);
        await started;

        signals.emit("SIGTERM");
        const shutdownPromise = shutdown("SIGTERM");
        signals.emit("SIGINT");
        assert.strictEqual(shutdown("SIGINT"), shutdownPromise);
        assert.equal(server.listening, false);
        assert.equal(db.open, true);
        assert.deepEqual(order, ["request-started"]);

        finishRequest();
        const response = await responsePromise;
        assert.equal(await response.text(), "finished");
        const result = await shutdownPromise;

        assert.deepEqual(result, { success: true });
        assert.equal(serverCloseCalls, 1);
        assert.equal(db.open, false);
        assert.deepEqual(order, [
            "request-started",
            "server-stopped",
            "session-store-closed",
            "database-closed"
        ]);
        assert.equal(signals.exitCode, undefined);
    } finally {
        if (server.listening) {
            server.close();
        }
        temporary.cleanup();
    }
});

test("shutdown continues to close the database and logs safe errors", async () => {
    const temporary = createTemporaryDatabase();
    const { db } = temporary;
    const secretLikeText = "sensitive-detail-that-must-not-be-logged";
    const messages = [];
    const logger = {
        info(message) {
            messages.push(message);
        },
        error(message) {
            messages.push(message);
        }
    };
    const server = http.createServer((_req, res) => res.end());
    const store = new SQLiteSessionStore(db);

    try {
        await listen(server);
        const shutdown = createGracefulShutdown({
            server,
            sessionStore: {
                close() {
                    store.close();
                    throw new Error(secretLikeText);
                }
            },
            db,
            logger
        });
        const result = await shutdown("SIGTERM");

        assert.deepEqual(result, { success: false });
        assert.equal(db.open, false);
        assert.ok(messages.some(message =>
            message.includes("Unable to close the SQLite session store (Error).")
        ));
        assert.equal(messages.join(" ").includes(secretLikeText), false);
    } finally {
        if (server.listening) {
            await new Promise(resolve => server.close(resolve));
        }
        temporary.cleanup();
    }
});

test("failed HTTP shutdown keeps the database open and marks signal shutdown failed", async () => {
    const temporary = createTemporaryDatabase();
    const { db } = temporary;
    let storeCloseCalls = 0;
    const messages = [];
    const logger = { info() {}, error(message) { messages.push(message); } };
    const signals = new EventEmitter();
    const shutdown = createGracefulShutdown({
        server: {
            close(callback) {
                callback(new Error("failure details must not be logged"));
            }
        },
        sessionStore: {
            close() {
                storeCloseCalls += 1;
            }
        },
        db,
        logger
    });
    registerShutdownSignals(shutdown, signals, logger);

    try {
        signals.emit("SIGTERM");
        const result = await shutdown("SIGTERM");
        signals.emit("SIGINT");
        await new Promise(resolve => setImmediate(resolve));

        assert.deepEqual(result, { success: false });
        assert.equal(db.open, true);
        assert.equal(storeCloseCalls, 0);
        assert.equal(signals.exitCode, 1);
        assert.equal(messages.join(" ").includes("failure details must not be logged"), false);
        assert.ok(messages.some(message =>
            message.includes("Unable to stop the HTTP server (Error)")
        ));
    } finally {
        temporary.cleanup();
    }
});
