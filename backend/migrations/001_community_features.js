function columnExists(db, tableName, columnName) {
    return db.prepare(`PRAGMA table_info(${tableName})`)
        .all()
        .some(column => column.name === columnName);
}

function addColumnIfMissing(db, tableName, columnName, definition) {
    if (!columnExists(db, tableName, columnName)) {
        db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
    }
}

function up(db) {
    addColumnIfMissing(db, "users", "is_active", "INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))");
    addColumnIfMissing(db, "users", "preferred_language", "TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'kn'))");
    addColumnIfMissing(db, "donations", "moderation_status", "TEXT NOT NULL DEFAULT 'Visible'");
    addColumnIfMissing(db, "requests", "moderation_status", "TEXT NOT NULL DEFAULT 'Visible'");
    addColumnIfMissing(db, "donations", "approx_latitude", "REAL");
    addColumnIfMissing(db, "donations", "approx_longitude", "REAL");
    addColumnIfMissing(db, "requests", "approx_latitude", "REAL");
    addColumnIfMissing(db, "requests", "approx_longitude", "REAL");

    db.exec(`
        CREATE TABLE IF NOT EXISTS donation_images (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            donation_id INTEGER NOT NULL,
            storage_key TEXT NOT NULL UNIQUE,
            mime_type TEXT NOT NULL CHECK (mime_type = 'image/webp'),
            size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
            width INTEGER NOT NULL CHECK (width > 0),
            height INTEGER NOT NULL CHECK (height > 0),
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (donation_id) REFERENCES donations(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS matches (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            donation_id INTEGER NOT NULL,
            request_id INTEGER NOT NULL,
            donor_id INTEGER NOT NULL,
            requester_id INTEGER NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('Requested', 'Accepted', 'Completed', 'Cancelled')),
            donor_confirmed_at DATETIME,
            requester_confirmed_at DATETIME,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (donation_id) REFERENCES donations(id),
            FOREIGN KEY (request_id) REFERENCES requests(id),
            FOREIGN KEY (donor_id) REFERENCES users(id),
            FOREIGN KEY (requester_id) REFERENCES users(id)
        );

        CREATE UNIQUE INDEX IF NOT EXISTS matches_one_active_donation
        ON matches (donation_id)
        WHERE status IN ('Requested', 'Accepted');

        CREATE UNIQUE INDEX IF NOT EXISTS matches_one_active_request
        ON matches (request_id)
        WHERE status IN ('Requested', 'Accepted');

        CREATE INDEX IF NOT EXISTS matches_donor_status
        ON matches (donor_id, status, updated_at);

        CREATE INDEX IF NOT EXISTS matches_requester_status
        ON matches (requester_id, status, updated_at);

        CREATE TABLE IF NOT EXISTS status_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            match_id INTEGER NOT NULL,
            actor_user_id INTEGER,
            entity_type TEXT NOT NULL CHECK (entity_type IN ('Donation', 'Request', 'Match')),
            from_status TEXT,
            to_status TEXT NOT NULL,
            note TEXT,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (match_id) REFERENCES matches(id),
            FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS status_events_match_created
        ON status_events (match_id, created_at);

        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            recipient_user_id INTEGER NOT NULL,
            event_type TEXT NOT NULL,
            payload_json TEXT NOT NULL DEFAULT '{}',
            is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (recipient_user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS notifications_recipient_unread
        ON notifications (recipient_user_id, is_read, created_at DESC);

        CREATE TABLE IF NOT EXISTS organisation_profiles (
            user_id INTEGER PRIMARY KEY,
            display_name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            locality TEXT NOT NULL DEFAULT '',
            verification_status TEXT NOT NULL DEFAULT 'Pending'
                CHECK (verification_status IN ('Pending', 'Verified', 'Rejected')),
            reviewed_by INTEGER,
            reviewed_at DATETIME,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS moderation_reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            reporter_user_id INTEGER,
            donation_id INTEGER,
            request_id INTEGER,
            reason TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Open'
                CHECK (status IN ('Open', 'Reviewed', 'Dismissed', 'Actioned')),
            reviewed_by INTEGER,
            reviewed_at DATETIME,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CHECK (
                (donation_id IS NOT NULL AND request_id IS NULL) OR
                (donation_id IS NULL AND request_id IS NOT NULL)
            ),
            FOREIGN KEY (reporter_user_id) REFERENCES users(id) ON DELETE SET NULL,
            FOREIGN KEY (donation_id) REFERENCES donations(id) ON DELETE CASCADE,
            FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE,
            FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS admin_audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor_user_id INTEGER,
            target_type TEXT NOT NULL,
            target_id INTEGER NOT NULL,
            action TEXT NOT NULL,
            details_json TEXT NOT NULL DEFAULT '{}',
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS admin_audit_created
        ON admin_audit_log (created_at DESC);

        CREATE INDEX IF NOT EXISTS donations_available_matching
        ON donations (status, moderation_status, category, locality);

        CREATE INDEX IF NOT EXISTS requests_pending_matching
        ON requests (status, moderation_status, category, locality);

        CREATE INDEX IF NOT EXISTS donations_user_created
        ON donations (user_id, created_at DESC);

        CREATE INDEX IF NOT EXISTS requests_user_created
        ON requests (user_id, created_at DESC);
    `);
}

module.exports = { up };
