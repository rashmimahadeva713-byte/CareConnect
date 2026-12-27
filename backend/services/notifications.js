function createNotification(db, recipientUserId, eventType, payload = {}) {
    db.prepare(`
        INSERT INTO notifications (recipient_user_id, event_type, payload_json)
        VALUES (?, ?, ?)
    `).run(recipientUserId, eventType, JSON.stringify(payload));
}

module.exports = { createNotification };
