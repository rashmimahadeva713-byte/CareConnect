const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("admin bootstrap refuses a missing database without creating one", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "careconnect-admin-script-test-"));
    const databasePath = path.join(directory, "missing.db");
    const scriptPath = path.join(__dirname, "..", "scripts", "promote-admin.js");

    try {
        const result = spawnSync(process.execPath, [scriptPath, "admin@example.test"], {
            cwd: path.join(__dirname, "..", ".."),
            env: {
                ...process.env,
                DATABASE_PATH: databasePath
            },
            encoding: "utf8"
        });

        assert.equal(result.status, 1);
        assert.match(result.stderr, /existing database file was not found/i);
        assert.equal(fs.existsSync(databasePath), false);
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});
