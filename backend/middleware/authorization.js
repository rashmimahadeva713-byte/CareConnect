function requireAuthentication(req, res, next) {
    const sessionUserId = req.session?.user?.id;

    if (!Number.isSafeInteger(sessionUserId)) {
        return res.status(401).json({ message: "Authentication required." });
    }

    try {
        const user = req.db.prepare(`
            SELECT id, name, email, role, is_active, preferred_language
            FROM users
            WHERE id = ?
        `).get(sessionUserId);

        if (!user || user.is_active !== 1) {
            req.session.destroy(() => {});
            return res.status(401).json({ message: "Authentication required." });
        }

        req.user = user;
        req.session.user = {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role
        };
        return next();
    } catch (error) {
        return next(error);
    }
}

function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({ message: "You do not have permission to perform this action." });
        }

        return next();
    };
}

function requireOrganisation(req, res, next) {
    if (req.user?.role !== "Organisation") {
        return res.status(403).json({ message: "An organisation account is required." });
    }

    const profile = req.db.prepare(`
        SELECT verification_status
        FROM organisation_profiles
        WHERE user_id = ?
    `).get(req.user.id);

    if (!profile || profile.verification_status !== "Verified") {
        return res.status(403).json({ message: "Your organisation profile must be verified first." });
    }

    return next();
}

function requireVerifiedOrganisationForWrite(req, res, next) {
    if (req.user?.role !== "Organisation") {
        return next();
    }
    return requireOrganisation(req, res, next);
}

module.exports = {
    requireAuthentication,
    requireRole,
    requireOrganisation,
    requireVerifiedOrganisationForWrite
};
