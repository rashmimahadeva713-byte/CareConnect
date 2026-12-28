const session = require("express-session");

class SQLiteSessionStore extends session.Store {
    constructor(db, { cleanupIntervalMs = 60 * 60 * 1000 } = {}) {
        super();
        this.db = db;
        this.getSession = db.prepare(`
            SELECT sess FROM sessions
            WHERE sid = ? AND expires_at > ?
        `);
        this.setSession = db.prepare(`
            INSERT INTO sessions (sid, sess, expires_at)
            VALUES (?, ?, ?)
            ON CONFLICT(sid) DO UPDATE SET
                sess = excluded.sess,
                expires_at = excluded.expires_at
        `);
        this.touchSession = db.prepare(`
            UPDATE sessions SET expires_at = ?
            WHERE sid = ? AND expires_at > ?
        `);
        this.destroySession = db.prepare("DELETE FROM sessions WHERE sid = ?");
        this.clearSessions = db.prepare("DELETE FROM sessions");
        this.deleteExpiredSessions = db.prepare("DELETE FROM sessions WHERE expires_at <= ?");

        this.cleanupTimer = setInterval(() => {
            this.deleteExpiredSessions.run(Date.now());
        }, cleanupIntervalMs);
        if (typeof this.cleanupTimer.unref === "function") {
            this.cleanupTimer.unref();
        }
    }

    get(sid, callback) {
        try {
            const now = Date.now();
            const row = this.getSession.get(sid, now);
            if (!row) {
                this.destroySession.run(sid);
                callback(null, null);
                return;
            }
            callback(null, JSON.parse(row.sess));
        } catch (error) {
            callback(error);
        }
    }

    set(sid, sessionData, callback) {
        try {
            const maxAge = sessionData?.cookie?.maxAge;
            const expiresAt = Number.isSafeInteger(maxAge)
                ? Date.now() + maxAge
                : Date.now() + 60 * 60 * 1000;
            this.setSession.run(sid, JSON.stringify(sessionData), expiresAt);
            callback?.(null);
        } catch (error) {
            callback?.(error);
        }
    }

    touch(sid, sessionData, callback) {
        try {
            const now = Date.now();
            const maxAge = sessionData?.cookie?.maxAge;
            const expiresAt = Number.isSafeInteger(maxAge)
                ? now + maxAge
                : now + 60 * 60 * 1000;
            this.touchSession.run(expiresAt, sid, now);
            callback?.(null);
        } catch (error) {
            callback?.(error);
        }
    }

    destroy(sid, callback) {
        try {
            this.destroySession.run(sid);
            callback?.(null);
        } catch (error) {
            callback?.(error);
        }
    }

    clear(callback) {
        try {
            this.clearSessions.run();
            callback?.(null);
        } catch (error) {
            callback?.(error);
        }
    }

    close() {
        clearInterval(this.cleanupTimer);
    }
}

module.exports = SQLiteSessionStore;
