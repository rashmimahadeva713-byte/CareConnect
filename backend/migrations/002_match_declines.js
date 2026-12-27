function up(db) {
    const hasDeclinedAt = db.prepare("PRAGMA table_info(matches)")
        .all()
        .some(column => column.name === "declined_at");

    if (!hasDeclinedAt) {
        db.exec("ALTER TABLE matches ADD COLUMN declined_at DATETIME");
    }
}

module.exports = { up };
