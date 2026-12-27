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
            SELECT r.id, r.user_id, r.item, r.category, r.quantity, r.locality, r.status
            FROM requests r
            WHERE r.id = ? AND r.user_id = ? AND r.status = 'Pending'
                AND r.moderation_status = 'Visible'
        `).all(requestId, userId)
        : db.prepare(`
            SELECT r.id, r.user_id, r.item, r.category, r.quantity, r.locality, r.status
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
    const declinedPairs = new Set(db.prepare(`
        SELECT donation_id, request_id FROM matches
        WHERE requester_id = ? AND declined_at IS NOT NULL
    `).all(userId).map(match => `${match.donation_id}:${match.request_id}`));

    const suggestions = [];
    for (const request of requests) {
        for (const donation of donations) {
            if (canMatch(donation, request) &&
                !declinedPairs.has(`${donation.id}:${request.id}`)) {
                suggestions.push({
                    donationId: donation.id,
                    requestId: request.id,
                    item: donation.item,
                    category: donation.category,
                    quantity: donation.quantity,
                    locality: donation.locality,
                    requestItem: request.item,
                    requestQuantity: request.quantity,
                    requestLocality: request.locality,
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

function getRequestSuggestions(db, userId, donationId) {
    const donations = donationId
        ? db.prepare(`
            SELECT d.id, d.user_id, d.item, d.category, d.quantity, d.locality, d.status
            FROM donations d
            WHERE d.id = ? AND d.user_id = ? AND d.status = 'Available'
                AND d.moderation_status = 'Visible'
        `).all(donationId, userId)
        : db.prepare(`
            SELECT d.id, d.user_id, d.item, d.category, d.quantity, d.locality, d.status
            FROM donations d
            WHERE d.user_id = ? AND d.status = 'Available'
                AND d.moderation_status = 'Visible'
            ORDER BY d.created_at DESC, d.id DESC
            LIMIT 100
        `).all(userId);

    const requests = db.prepare(`
        SELECT r.id, r.item, r.category, r.quantity, r.locality
        FROM requests r
        JOIN users requester ON requester.id = r.user_id AND requester.is_active = 1
        WHERE r.user_id != ? AND r.status = 'Pending'
            AND r.moderation_status = 'Visible'
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT 500
    `).all(userId);
    const declinedPairs = new Set(db.prepare(`
        SELECT donation_id, request_id FROM matches
        WHERE donor_id = ? AND declined_at IS NOT NULL
    `).all(userId).map(match => `${match.donation_id}:${match.request_id}`));

    const suggestions = [];
    const suggestedPairs = new Set();
    for (const donation of donations) {
        for (const request of requests) {
            if (canMatch(donation, request) &&
                !declinedPairs.has(`${donation.id}:${request.id}`)) {
                suggestions.push({
                    donationId: donation.id,
                    donationItem: donation.item,
                    donationQuantity: donation.quantity,
                    donationLocality: donation.locality,
                    requestId: request.id,
                    requestItem: request.item,
                    category: request.category,
                    requestQuantity: request.quantity,
                    requestLocality: request.locality,
                    matchStatus: "Pending"
                });
                suggestedPairs.add(`${donation.id}:${request.id}`);
            }
            if (suggestions.length >= 50) {
                return suggestions;
            }
        }
    }

    const activeMatches = db.prepare(`
        SELECT d.id AS donation_id, d.item AS donation_item,
            d.quantity AS donation_quantity, d.category,
            d.locality AS donation_locality,
            r.id AS request_id, r.item AS request_item,
            r.quantity AS request_quantity, r.locality AS request_locality,
            m.status AS match_status
        FROM matches m
        JOIN donations d ON d.id = m.donation_id
        JOIN requests r ON r.id = m.request_id
        JOIN users requester ON requester.id = r.user_id AND requester.is_active = 1
        WHERE m.donor_id = ?
            AND (? IS NULL OR d.id = ?)
            AND m.status IN ('Requested', 'Accepted')
            AND m.declined_at IS NULL
            AND d.moderation_status = 'Visible'
            AND r.moderation_status = 'Visible'
        ORDER BY m.updated_at DESC, m.id DESC
        LIMIT 50
    `).all(userId, donationId ?? null, donationId ?? null);

    for (const match of activeMatches) {
        const pair = `${match.donation_id}:${match.request_id}`;
        if (suggestedPairs.has(pair) || suggestions.length >= 50) {
            continue;
        }
        suggestions.push({
            donationId: match.donation_id,
            donationItem: match.donation_item,
            donationQuantity: match.donation_quantity,
            donationLocality: match.donation_locality,
            requestId: match.request_id,
            requestItem: match.request_item,
            category: match.category,
            requestQuantity: match.request_quantity,
            requestLocality: match.request_locality,
            matchStatus: match.match_status
        });
    }

    return suggestions;
}

module.exports = { canMatch, getRequestSuggestions, getSuggestions, normalizeMatchText };
