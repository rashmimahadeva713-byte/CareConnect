const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Database = require("better-sqlite3");
const runMigrations = require("../migrations");

test("community migrations preserve legacy rows and remain idempotent", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "careconnect-migration-test-"));
    const databasePath = path.join(directory, "legacy.db");
    const db = new Database(databasePath);
    db.pragma("foreign_keys = ON");
    db.exec(`
        CREATE TABLE users (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password TEXT NOT NULL,
            role TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE donations (
            id INTEGER PRIMARY KEY,
            user_id INTEGER,
            category TEXT NOT NULL,
            item TEXT NOT NULL,
            quantity TEXT NOT NULL,
            locality TEXT NOT NULL,
            status TEXT DEFAULT 'Available',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        );
        CREATE TABLE requests (
            id INTEGER PRIMARY KEY,
            user_id INTEGER,
            category TEXT NOT NULL,
            item TEXT NOT NULL,
            quantity TEXT NOT NULL,
            locality TEXT NOT NULL,
            status TEXT DEFAULT 'Pending',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        );
        CREATE TABLE contact_messages (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            email TEXT NOT NULL,
            subject TEXT NOT NULL,
            message TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'New',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO users VALUES (1, 'Legacy User', 'legacy@example.test', 'hash', 'Individual', CURRENT_TIMESTAMP);
        INSERT INTO donations VALUES (1, 1, 'Food', 'Rice', '1 bag', 'Central', 'Available', CURRENT_TIMESTAMP);
        INSERT INTO donations VALUES (2, NULL, 'Clothing', 'Coat', '1', 'Central', 'Available', CURRENT_TIMESTAMP);
        INSERT INTO requests VALUES (1, 1, 'Education', 'Books', '2', 'Central', 'Pending', CURRENT_TIMESTAMP);
        INSERT INTO contact_messages VALUES (1, 'Legacy User', 'legacy@example.test', 'Hello', 'Preserve this', 'New', CURRENT_TIMESTAMP);
    `);

    try {
        runMigrations(db);
        runMigrations(db);

        assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users").get().count, 1);
        assert.equal(db.prepare("SELECT COUNT(*) AS count FROM donations").get().count, 2);
        assert.equal(db.prepare("SELECT user_id FROM donations WHERE id = 2").get().user_id, null);
        assert.equal(db.prepare("SELECT status FROM donations WHERE id = 1").get().status, "Available");
        assert.equal(db.prepare("SELECT COUNT(*) AS count FROM requests").get().count, 1);
        assert.equal(db.prepare("SELECT COUNT(*) AS count FROM contact_messages").get().count, 1);
        assert.equal(db.prepare("SELECT is_active FROM users WHERE id = 1").get().is_active, 1);
        assert.equal(db.prepare("SELECT preferred_language FROM users WHERE id = 1").get().preferred_language, "en");
        assert.equal(db.prepare("SELECT COUNT(*) AS count FROM schema_migrations").get().count, 3);
        assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sessions").get().count, 0);
        assert.deepEqual(db.pragma("foreign_key_check"), []);
    } finally {
        db.close();
        fs.rmSync(directory, { recursive: true, force: true });
    }
});

test("match decline migration preserves existing match rows and is idempotent", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "careconnect-match-migration-test-"));
    const db = new Database(path.join(directory, "matches.db"));
    db.exec(`
        CREATE TABLE schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO schema_migrations (version, name) VALUES (1, 'community_features');
        CREATE TABLE matches (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            donation_id INTEGER NOT NULL,
            request_id INTEGER NOT NULL,
            donor_id INTEGER NOT NULL,
            requester_id INTEGER NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('Requested', 'Accepted', 'Completed', 'Cancelled')),
            donor_confirmed_at DATETIME,
            requester_confirmed_at DATETIME,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO matches (id, donation_id, request_id, donor_id, requester_id, status)
        VALUES (7, 11, 13, 17, 19, 'Accepted');
    `);

    try {
        runMigrations(db);
        runMigrations(db);

        assert.deepEqual(
            db.prepare("SELECT id, donation_id, request_id, donor_id, requester_id, status, declined_at FROM matches").get(),
            {
                id: 7,
                donation_id: 11,
                request_id: 13,
                donor_id: 17,
                requester_id: 19,
                status: "Accepted",
                declined_at: null
            }
        );
        assert.equal(db.prepare("SELECT COUNT(*) AS count FROM schema_migrations").get().count, 3);
        assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sessions").get().count, 0);
    } finally {
        db.close();
        fs.rmSync(directory, { recursive: true, force: true });
    }
});
