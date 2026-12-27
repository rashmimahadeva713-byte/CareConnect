const fs = require("node:fs");
const path = require("node:path");

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error("Usage: node backend/scripts/promote-admin.js <existing-user-email>");
    process.exitCode = 1;
} else {
    require("dotenv").config({
        path: path.join(__dirname, "..", "..", ".env")
    });
    const databasePath = process.env.DATABASE_PATH
        ? path.resolve(process.env.DATABASE_PATH)
        : path.join(__dirname, "..", "careconnect.db");

    if (!fs.existsSync(databasePath)) {
        console.error("The existing database file was not found.");
        process.exitCode = 1;
    } else {
        const db = require("../database");
        try {
            const user = db.prepare("SELECT id, role FROM users WHERE lower(email) = ?").get(email);
            if (!user) {
                console.error("No existing account matches that email.");
                process.exitCode = 1;
            } else {
                db.transaction(() => {
                    db.prepare("UPDATE users SET role = 'Admin' WHERE id = ?").run(user.id);
                    db.prepare(`
                        INSERT INTO admin_audit_log (target_type, target_id, action, details_json)
                        VALUES ('User', ?, 'bootstrap_admin', ?)
                    `).run(user.id, JSON.stringify({ previousRole: user.role }));
                }).immediate();
                console.log(`Administrator role granted to existing user ID ${user.id}.`);
            }
        } finally {
            db.close();
        }
    }
}
