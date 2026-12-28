const communityFeatures = require("./001_community_features");
const matchDeclines = require("./002_match_declines");
const sqliteSessions = require("./003_sqlite_sessions");

const migrations = [
    { version: 1, name: "community_features", up: communityFeatures.up },
    { version: 2, name: "match_declines", up: matchDeclines.up },
    { version: 3, name: "sqlite_sessions", up: sqliteSessions.up }
];

function runMigrations(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);

    for (const migration of migrations) {
        db.transaction(() => {
            const applied = db.prepare(
                "SELECT 1 FROM schema_migrations WHERE version = ?"
            ).get(migration.version);
            if (applied) {
                return;
            }
            migration.up(db);
            db.prepare(
                "INSERT INTO schema_migrations (version, name) VALUES (?, ?)"
            ).run(migration.version, migration.name);
        }).immediate();
    }
}

module.exports = runMigrations;
