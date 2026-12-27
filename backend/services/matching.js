function normalizeMatchText(value) {
    return value
        .normalize("NFKC")
        .toLocaleLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim()
        .replace(/\s+/g, " ");
}

function canMatch(donation, request) {
    return donation.category === request.category &&
        normalizeMatchText(donation.item) === normalizeMatchText(request.item) &&
        normalizeMatchText(donation.locality) === normalizeMatchText(request.locality);
}

function getSuggestions(db, userId, requestId) {
    const requests = requestId
        ? db.prepare(`
            SELECT r.id, r.user_id, r.item, r.category, r.locality, r.status
            FROM requests r
            WHERE r.id = ? AND r.user_id = ? AND r.status = 'Pending'
                AND r.moderation_status = 'Visible'
        `).all(requestId, userId)
        : db.prepare(`
            SELECT r.id, r.user_id, r.item, r.category, r.locality, r.status
            FROM requests r
            WHERE r.user_id = ? AND r.status = 'Pending'
                AND r.moderation_status = 'Visible'
            ORDER BY r.created_at DESC, r.id DESC
        `).all(userId);

    if (requests.length === 0) {
        return [];
    }

    const donations = db.prepare(`
        SELECT d.id, d.user_id, d.item, d.category, d.quantity, d.locality, d.status, d.created_at
        FROM donations d
        JOIN users donor ON donor.id = d.user_id AND donor.is_active = 1
        WHERE d.status = 'Available'
            AND d.moderation_status = 'Visible'
            AND d.user_id IS NOT NULL
            AND d.user_id != ?
        ORDER BY d.created_at DESC, d.id DESC
        LIMIT 500
    `).all(userId);

    const suggestions = [];
    for (const request of requests) {
        for (const donation of donations) {
            if (canMatch(donation, request)) {
                suggestions.push({
                    donationId: donation.id,
                    requestId: request.id,
                    item: donation.item,
                    category: donation.category,
                    quantity: donation.quantity,
                    locality: donation.locality,
                    createdAt: donation.created_at
                });
            }
            if (suggestions.length >= 50) {
                return suggestions;
            }
        }
    }

    return suggestions;
}

module.exports = { canMatch, getSuggestions, normalizeMatchText };
