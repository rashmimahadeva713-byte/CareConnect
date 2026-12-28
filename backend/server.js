
require("dotenv").config({
    path: require("node:path").join(__dirname, "..", ".env")
});

const { validateEnvironment } = require("./config/environment");
const environment = validateEnvironment(process.env);

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const session = require("express-session");
const { rateLimit } = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");
const db = require("./database");
const SQLiteSessionStore = require("./services/sqlite-session-store");
const {
    createGracefulShutdown,
    registerShutdownSignals
} = require("./services/graceful-shutdown");
const {
    requireAuthentication,
    requireVerifiedOrganisationForWrite,
    requireRole
} = require("./middleware/authorization");
const { createNotification } = require("./services/notifications");
const { canMatch, getRequestSuggestions, getSuggestions } = require("./services/matching");
const {
    MAX_IMAGE_BYTES,
    ImageValidationError,
    deleteImages,
    parseDonationImages,
    resolveImagePath,
    writeImages
} = require("./services/image-storage");
const { normalizeCoordinates } = require("./services/location");
const { translateApiMessage } = require("./services/translations");

const app = express();
const PORT = environment.port;
const isProduction = environment.isProduction;
const sessionSecret = environment.sessionSecret;
const sessionStore = new SQLiteSessionStore(db);
const allowedOrigins = new Set([
    ...environment.allowedOrigins,
    ...(isProduction ? [] : [
        "http://127.0.0.1:5500",
        "http://localhost:5500",
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ])
]);
const allowedRoles = new Set(["Individual", "Organisation"]);
const resetTokenLifetimeMs = 15 * 60 * 1000;
const passwordResetTokens = new Map();
const donationCategories = new Set([
    "Food",
    "Clothing",
    "Shelter Essentials",
    "Medical Support",
    "Education"
]);
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: process.env.NODE_ENV === "test" ? 100 : 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { message: "Too many account attempts. Please try again later." }
});
const contactLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { message: "Too many messages were submitted. Please try again later." }
});
const uploadLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    skip: req => !req.is("multipart/form-data"),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { message: "Too many image uploads. Please try again later." }
});

function removeExpiredPasswordResetTokens() {
    const now = Date.now();

    for (const [tokenDigest, resetToken] of passwordResetTokens) {
        if (resetToken.expiresAt <= now) {
            passwordResetTokens.delete(tokenDigest);
        }
    }
}

// Middleware
app.use(helmet());
app.set("trust proxy", environment.trustProxy);
app.use(cors({
    origin(origin, callback) {
        if (!origin) {
            callback(null, true);
            return;
        }
        if (!allowedOrigins.has(origin)) {
            callback(Object.assign(new Error("Untrusted request origin."), {
                statusCode: 403
            }));
            return;
        }
        callback(null, true);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Accept-Language"],
    credentials: true
}));
app.use(express.json({ limit: "10kb" }));
app.use("/api", (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        return next();
    }

    const origin = req.get("origin");
    if (!origin || !allowedOrigins.has(origin)) {
        return res.status(403).json({ message: "Untrusted request origin." });
    }
    return next();
});
app.use(session({
    name: "careconnect.sid",
    secret: sessionSecret || crypto.randomBytes(32).toString("hex"),
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: environment.secure,
        sameSite: environment.sameSite,
        maxAge: environment.sessionCookieMaxAge,
        path: "/"
    }
}));

// Connect database
app.use((req, res, next) => {
    req.db = db;
    next();
});

app.get("/api/health", (req, res) => {
    try {
        db.prepare("SELECT 1").get();
        return res.status(200).json({
            status: "ok",
            database: "ok"
        });
    } catch (error) {
        console.error("Health check database query failed:", error);
        return res.status(503).json({
            status: "degraded",
            database: "unavailable"
        });
    }
});

app.use("/api", (req, res, next) => {
    req.language = req.get("accept-language")?.split(",")[0].trim().toLowerCase() === "kn"
        ? "kn"
        : "en";
    const json = res.json.bind(res);
    res.json = body => {
        if (body && typeof body === "object" && typeof body.message === "string") {
            return json({
                ...body,
                message: translateApiMessage(body.message, req.language)
            });
        }
        return json(body);
    };
    return next();
});

function recordStatusEvent(dbConnection, matchId, actorUserId, entityType, fromStatus, toStatus, note = null) {
    dbConnection.prepare(`
        INSERT INTO status_events
        (match_id, actor_user_id, entity_type, from_status, to_status, note)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run(matchId, actorUserId, entityType, fromStatus, toStatus, note);
}

function readApproximateLocation(body) {
    const parseCoordinate = value => {
        if (value === undefined || value === null || value === "") {
            return undefined;
        }
        if (typeof value === "string") {
            if (!value.trim()) {
                return undefined;
            }
            return Number(value.trim());
        }
        return value;
    };

    return normalizeCoordinates(
        parseCoordinate(body.approxLatitude),
        parseCoordinate(body.approxLongitude)
    );
}

function recordAdminAction(dbConnection, actorUserId, targetType, targetId, action, details = {}) {
    dbConnection.prepare(`
        INSERT INTO admin_audit_log
        (actor_user_id, target_type, target_id, action, details_json)
        VALUES (?, ?, ?, ?, ?)
    `).run(actorUserId, targetType, targetId, action, JSON.stringify(details));
}

// Home route
app.get("/", (req, res) => {
    res.send("CareConnect Backend is running successfully!");
});

// Register a new account
app.post("/api/register", authLimiter, async (req, res) => {
    const body = req.body;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return res.status(400).json({
            message: "Please provide valid account details."
        });
    }

    const { name, email, password, role } = body;

    if (
        typeof name !== "string" ||
        name.trim().length < 1 ||
        name.trim().length > 100 ||
        typeof email !== "string" ||
        email.trim().length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        typeof password !== "string" ||
        password.length < 8 ||
        Buffer.byteLength(password, "utf8") > 72 ||
        typeof role !== "string" ||
        !allowedRoles.has(role)
    ) {
        return res.status(400).json({
            message: "Enter a valid name, email, password (8-72 bytes), and account type."
        });
    }

    const normalizedEmail = email.trim().toLowerCase();

    try {
        const existingUser = db.prepare(
            "SELECT id FROM users WHERE lower(email) = ?"
        ).get(normalizedEmail);

        if (existingUser) {
            return res.status(409).json({
                message: "An account with this email already exists."
            });
        }

        const passwordHash = await bcrypt.hash(password, 12);
        const result = db.prepare(`
            INSERT INTO users (name, email, password, role)
            VALUES (?, ?, ?, ?)
        `).run(name.trim(), normalizedEmail, passwordHash, role);

        return res.status(201).json({
            message: "Account created successfully. You can now log in.",
            user: {
                id: result.lastInsertRowid,
                name: name.trim(),
                email: normalizedEmail,
                role
            }
        });
    } catch (error) {
        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
            return res.status(409).json({
                message: "An account with this email already exists."
            });
        }

        console.error("Unable to register account:", error);
        return res.status(500).json({
            message: "Unable to create account."
        });
    }
});

// Verify credentials and establish an HTTP-only session
app.post("/api/login", authLimiter, async (req, res) => {
    const body = req.body;

    if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        typeof body.email !== "string" ||
        typeof body.password !== "string" ||
        !body.email.trim() ||
        !body.password ||
        Buffer.byteLength(body.password, "utf8") > 72
    ) {
        return res.status(400).json({
            message: "Please provide your email and password."
        });
    }

    try {
        const user = db.prepare(`
            SELECT id, name, email, password, role, is_active
            FROM users
            WHERE lower(email) = ?
        `).get(body.email.trim().toLowerCase());

        if (!user || user.is_active !== 1 ||
            !(await bcrypt.compare(body.password, user.password))) {
            return res.status(401).json({
                message: "Invalid email or password."
            });
        }

        const publicUser = {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role
        };

        await new Promise((resolve, reject) => {
            req.session.regenerate(error => {
                if (error) {
                    reject(error);
                    return;
                }

                req.session.user = publicUser;
                req.session.save(saveError => {
                    if (saveError) {
                        reject(saveError);
                        return;
                    }

                    resolve();
                });
            });
        });

        return res.json({
            message: "Login successful.",
            user: publicUser
        });
    } catch (error) {
        console.error("Unable to log in:", error);
        return res.status(500).json({
            message: "Unable to log in right now."
        });
    }
});

app.get("/api/session", requireAuthentication, (req, res) => {
    return res.json({
        user: req.session.user,
        language: req.user.preferred_language
    });
});

app.post("/api/logout", (req, res) => {
    req.session.destroy(error => {
        if (error) {
            console.error("Unable to log out:", error);
            return res.status(500).json({
                message: "Unable to log out right now."
            });
        }

        res.clearCookie("careconnect.sid", {
            httpOnly: true,
            secure: environment.secure,
            sameSite: environment.sameSite,
            path: "/"
        });
        return res.json({
            message: "You have been logged out."
        });
    });
});

app.post("/api/contact", contactLimiter, (req, res) => {
    const body = req.body;
    const { name, email, subject, message } = body || {};

    if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        typeof name !== "string" ||
        name.trim().length < 1 ||
        name.trim().length > 100 ||
        typeof email !== "string" ||
        email.trim().length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        typeof subject !== "string" ||
        subject.trim().length < 1 ||
        subject.trim().length > 120 ||
        typeof message !== "string" ||
        message.trim().length < 1 ||
        Buffer.byteLength(message.trim(), "utf8") > 5000
    ) {
        return res.status(400).json({
            message: "Please provide a valid name, email, subject, and message."
        });
    }

    try {
        req.db.prepare(`
            INSERT INTO contact_messages (name, email, subject, message)
            VALUES (?, ?, ?, ?)
        `).run(
            name.trim(),
            email.trim().toLowerCase(),
            subject.trim(),
            message.trim()
        );

        return res.status(201).json({
            message: "Your message has been received."
        });
    } catch (error) {
        console.error("Unable to save contact message:", error);
        return res.status(500).json({
            message: "Unable to save your message."
        });
    }
});

// Issue a reset token and deliver it by email in production.
app.post("/api/password-reset/request", authLimiter, async (req, res) => {
    const { email } = req.body || {};

    if (
        !req.body ||
        typeof req.body !== "object" ||
        Array.isArray(req.body) ||
        typeof email !== "string" ||
        email.trim().length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    ) {
        return res.status(400).json({
            message: "Please provide a valid email address."
        });
    }

    try {
        const user = db.prepare(
            "SELECT id FROM users WHERE lower(email) = ?"
        ).get(email.trim().toLowerCase());

        if (!user) {
            return res.json({
                message: "If the account exists, password reset instructions are available."
            });
        }

        removeExpiredPasswordResetTokens();
        for (const [tokenDigest, resetToken] of passwordResetTokens) {
            if (resetToken.userId === user.id) {
                passwordResetTokens.delete(tokenDigest);
            }
        }

        const token = crypto.randomBytes(32).toString("hex");
        const tokenDigest = crypto.createHash("sha256").update(token).digest("hex");

        if (isProduction) {
            const apiKey = process.env.RESEND_API_KEY;
            if (!apiKey) {
                console.error("Password reset email delivery is not configured.");
                return res.status(503).json({
                    message: "Password reset email delivery is not configured."
                });
            }

            let emailResponse;
            try {
                emailResponse = await fetch("https://api.resend.com/emails", {
                    method: "POST",
                    headers: {
                        "Authorization": `Bearer ${apiKey}`,
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        from: process.env.RESEND_FROM_EMAIL || "onboarding@resend.dev",
                        to: [email.trim()],
                        subject: "Your CareConnect password reset",
                        text: `Your password reset token is: ${token}\n\nThis token expires in 15 minutes and can be used only once.`
                    })
                });
            } catch {
                console.error("Password reset email delivery failed.");
                return res.status(502).json({
                    message: "Unable to send password reset email."
                });
            }

            if (!emailResponse.ok) {
                console.error(
                    "Password reset email delivery failed with status:",
                    emailResponse.status
                );
                return res.status(502).json({
                    message: "Unable to send password reset email."
                });
            }
        }

        passwordResetTokens.set(tokenDigest, {
            userId: user.id,
            expiresAt: Date.now() + resetTokenLifetimeMs
        });

        if (isProduction) {
            return res.json({
                message: "If the account exists, password reset instructions are available."
            });
        }

        return res.json({
            message: "Development demo only: email delivery is simulated. Use this one-time token within 15 minutes.",
            demoResetToken: token,
            expiresInMinutes: 15
        });
    } catch (error) {
        console.error("Unable to request password reset.");
        return res.status(500).json({
            message: "Unable to start password reset."
        });
    }
});

// Verify the one-time token before updating the stored password hash.
app.post("/api/password-reset/confirm", authLimiter, async (req, res) => {
    const { token, newPassword } = req.body || {};

    if (
        !req.body ||
        typeof req.body !== "object" ||
        Array.isArray(req.body) ||
        typeof token !== "string" ||
        !/^[a-f0-9]{64}$/i.test(token) ||
        typeof newPassword !== "string" ||
        newPassword.length < 8 ||
        Buffer.byteLength(newPassword, "utf8") > 72
    ) {
        return res.status(400).json({
            message: "Provide a valid reset token and a password of 8-72 bytes."
        });
    }

    removeExpiredPasswordResetTokens();
    const tokenDigest = crypto.createHash("sha256").update(token).digest("hex");
    const resetToken = passwordResetTokens.get(tokenDigest);

    if (!resetToken || resetToken.expiresAt <= Date.now()) {
        passwordResetTokens.delete(tokenDigest);
        return res.status(400).json({
            message: "This reset token is invalid or expired. Request a new one."
        });
    }

    passwordResetTokens.delete(tokenDigest);

    try {
        const passwordHash = await bcrypt.hash(newPassword, 12);
        const result = db.prepare(
            "UPDATE users SET password = ? WHERE id = ?"
        ).run(passwordHash, resetToken.userId);

        if (result.changes !== 1) {
            return res.status(400).json({
                message: "This reset token is invalid or expired. Request a new one."
            });
        }

        return res.json({
            message: "Password reset successfully. You can now log in."
        });
    } catch (error) {
        console.error("Unable to reset password:", error);
        return res.status(500).json({
            message: "Unable to reset password."
        });
    }
});

// Get available community donations without exposing donor identifiers
app.get("/api/explore/donations", (req, res) => {
    try {
        const donations = req.db.prepare(`
            SELECT d.id, d.item, d.category, d.quantity, d.locality, d.status, d.created_at
            FROM donations d
            WHERE d.status = 'Available' AND d.moderation_status = 'Visible'
                AND (d.user_id IS NULL OR EXISTS (
                    SELECT 1 FROM users u WHERE u.id = d.user_id AND u.is_active = 1
                ))
            ORDER BY d.created_at DESC, d.id DESC
        `).all();

        const listings = donations.map(donation => {
            const images = req.db.prepare(`
                SELECT id
                FROM donation_images
                WHERE donation_id = ?
                ORDER BY id
            `).all(donation.id);
            return {
                ...donation,
                imageUrls: images.map(image =>
                    `/api/donations/${donation.id}/images/${image.id}`
                )
            };
        });

        return res.json(listings);
    } catch (error) {
        console.error("Unable to load community donations:", error);
        return res.status(500).json({
            message: "Unable to load community donations."
        });
    }
});

// Get the current user's donation activity
app.get("/api/donations", requireAuthentication, (req, res) => {
    try {
        const donations = req.db.prepare(`
            SELECT id, item, category, quantity, locality, status, created_at
            FROM donations
            WHERE user_id = ?
            ORDER BY created_at DESC, id DESC
        `).all(req.user.id);

        return res.json(donations);
    } catch (error) {
        console.error("Unable to load donation activity:", error);
        return res.status(500).json({
            message: "Unable to load donation activity."
        });
    }
});

// Submit a donation
app.post(
    "/api/donations",
    requireAuthentication,
    requireVerifiedOrganisationForWrite,
    uploadLimiter,
    parseDonationImages,
    async (req, res, next) => {
    const body = req.body;
    const { category, item, quantity, locality } = body || {};

    if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        typeof category !== "string" ||
        !donationCategories.has(category) ||
        typeof item !== "string" ||
        item.trim().length < 1 ||
        item.trim().length > 120 ||
        typeof quantity !== "string" ||
        quantity.trim().length < 1 ||
        quantity.trim().length > 100 ||
        typeof locality !== "string" ||
        locality.trim().length < 1 ||
        locality.trim().length > 120
    ) {
        return res.status(400).json({
            message: "Please provide a valid category, item, quantity, and locality."
        });
    }

    let location;
    try {
        location = readApproximateLocation(body);
    } catch (error) {
        return res.status(400).json({ message: error.message });
    }

    let images;
    try {
        images = await writeImages(req.files);
        const result = req.db.transaction(() => {
            const donation = req.db.prepare(`
                INSERT INTO donations
                (user_id, category, item, quantity, locality, approx_latitude, approx_longitude)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(
                req.user.id,
                category.trim(),
                item.trim(),
                quantity.trim(),
                locality.trim(),
                location?.latitude ?? null,
                location?.longitude ?? null
            );

            for (const image of images) {
                req.db.prepare(`
                    INSERT INTO donation_images
                    (donation_id, storage_key, mime_type, size_bytes, width, height)
                    VALUES (?, ?, ?, ?, ?, ?)
                `).run(
                    donation.lastInsertRowid,
                    image.storageKey,
                    image.mimeType,
                    image.sizeBytes,
                    image.width,
                    image.height
                );
            }
            const pendingRequests = req.db.prepare(`
                SELECT r.id, r.user_id, r.item, r.category, r.locality
                FROM requests r
                JOIN users requester ON requester.id = r.user_id AND requester.is_active = 1
                WHERE r.status = 'Pending' AND r.moderation_status = 'Visible'
                    AND r.user_id != ?
                ORDER BY r.id DESC
                LIMIT 100
            `).all(req.user.id);
            for (const pendingRequest of pendingRequests) {
                if (canMatch(
                    { item, category, locality },
                    pendingRequest
                )) {
                    createNotification(req.db, pendingRequest.user_id, "donation_match_found", {
                        donationId: donation.lastInsertRowid,
                        requestId: pendingRequest.id,
                        item: item.trim()
                    });
                }
            }
            return donation;
        }).immediate();

        return res.status(201).json({
            message: "Donation submitted successfully!",
            donationId: result.lastInsertRowid
        });
    } catch (error) {
        if (images) {
            await deleteImages(images);
        }
        return next(error);
    }
});

// Get the current user's request activity
app.get("/api/requests", requireAuthentication, (req, res) => {
    try {
        const requests = req.db.prepare(`
            SELECT id, item, category, quantity, locality, status, created_at
            FROM requests
            WHERE user_id = ?
            ORDER BY created_at DESC, id DESC
        `).all(req.user.id);

        return res.json(requests);
    } catch (error) {
        console.error("Unable to load request activity:", error);
        return res.status(500).json({
            message: "Unable to load request activity."
        });
    }
});

// Submit a request for help
app.post(
    "/api/requests",
    requireAuthentication,
    requireVerifiedOrganisationForWrite,
    (req, res) => {
    const body = req.body;
    const { category, item, quantity, locality } = body || {};

    if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        typeof category !== "string" ||
        !donationCategories.has(category) ||
        typeof item !== "string" ||
        item.trim().length < 1 ||
        item.trim().length > 120 ||
        typeof quantity !== "string" ||
        quantity.trim().length < 1 ||
        quantity.trim().length > 100 ||
        typeof locality !== "string" ||
        locality.trim().length < 1 ||
        locality.trim().length > 120
    ) {
        return res.status(400).json({
            message: "Please provide a valid category, item, quantity, and locality."
        });
    }

    let location;
    try {
        location = readApproximateLocation(body);
    } catch (error) {
        return res.status(400).json({ message: error.message });
    }

    try {
        const result = req.db.transaction(() => {
            const request = req.db.prepare(`
                INSERT INTO requests
                (user_id, category, item, quantity, locality, approx_latitude, approx_longitude)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(
                req.user.id,
                category.trim(),
                item.trim(),
                quantity.trim(),
                locality.trim(),
                location?.latitude ?? null,
                location?.longitude ?? null
            );
            const availableDonations = req.db.prepare(`
                SELECT d.id, d.user_id, d.item, d.category, d.locality
                FROM donations d
                JOIN users donor ON donor.id = d.user_id AND donor.is_active = 1
                WHERE d.status = 'Available' AND d.moderation_status = 'Visible'
                    AND d.user_id IS NOT NULL AND d.user_id != ?
                ORDER BY d.id DESC
                LIMIT 100
            `).all(req.user.id);
            for (const donation of availableDonations) {
                if (canMatch(donation, { item, category, locality })) {
                    createNotification(req.db, donation.user_id, "request_match_found", {
                        donationId: donation.id,
                        requestId: request.lastInsertRowid,
                        item: item.trim()
                    });
                }
            }
            return request;
        }).immediate();

        return res.status(201).json({
            message: "Help request submitted successfully.",
            requestId: result.lastInsertRowid
        });
    } catch (error) {
        console.error("Unable to save help request:", error);
        return res.status(500).json({
            message: "Unable to save your request."
        });
    }
});

app.get("/api/impact", (req, res) => {
    try {
        const impact = req.db.prepare(`
            SELECT
                (SELECT COUNT(*) FROM matches WHERE status = 'Completed') AS completedExchanges,
                (SELECT COUNT(*) FROM donations
                    WHERE moderation_status = 'Visible'
                        AND (user_id IS NULL OR EXISTS (
                            SELECT 1 FROM users u WHERE u.id = donations.user_id AND u.is_active = 1
                        ))) AS sharedItems,
                (SELECT COUNT(*) FROM users WHERE is_active = 1) AS activeCommunityMembers
        `).get();
        return res.json(impact);
    } catch (error) {
        console.error("Unable to load community impact:", error);
        return res.status(500).json({ message: "Unable to load community impact." });
    }
});

app.get("/api/explore/locations", (req, res) => {
    try {
        const locations = req.db.prepare(`
            SELECT approx_latitude AS latitude, approx_longitude AS longitude,
                COUNT(*) AS listingCount,
                GROUP_CONCAT(DISTINCT category) AS categories
            FROM (
                SELECT d.approx_latitude, d.approx_longitude, d.category
                FROM donations d
                WHERE d.status = 'Available' AND d.moderation_status = 'Visible'
                    AND d.approx_latitude IS NOT NULL AND d.approx_longitude IS NOT NULL
                    AND (d.user_id IS NULL OR EXISTS (
                        SELECT 1 FROM users u WHERE u.id = d.user_id AND u.is_active = 1
                    ))
                UNION ALL
                SELECT r.approx_latitude, r.approx_longitude, r.category
                FROM requests r
                WHERE r.status = 'Pending' AND r.moderation_status = 'Visible'
                    AND r.approx_latitude IS NOT NULL AND r.approx_longitude IS NOT NULL
                    AND (r.user_id IS NULL OR EXISTS (
                        SELECT 1 FROM users u WHERE u.id = r.user_id AND u.is_active = 1
                    ))
            )
            GROUP BY approx_latitude, approx_longitude
            HAVING COUNT(*) >= 3
            ORDER BY listingCount DESC
        `).all();
        return res.json(locations);
    } catch (error) {
        console.error("Unable to load community map:", error);
        return res.status(500).json({ message: "Unable to load community map." });
    }
});

app.get(
    "/api/matches/suggestions",
    requireAuthentication,
    (req, res) => {
        const requestId = req.query.requestId === undefined
            ? undefined
            : Number(req.query.requestId);
        if (requestId !== undefined && (!Number.isSafeInteger(requestId) || requestId < 1)) {
            return res.status(400).json({ message: "Invalid help request." });
        }
        try {
            return res.json(getSuggestions(req.db, req.user.id, requestId));
        } catch (error) {
            console.error("Unable to find matching donations:", error);
            return res.status(500).json({ message: "Unable to find matching donations." });
        }
    }
);

app.get("/api/matches/request-suggestions", requireAuthentication, (req, res) => {
    const donationId = req.query.donationId === undefined
        ? undefined
        : Number(req.query.donationId);
    if (donationId !== undefined && (!Number.isSafeInteger(donationId) || donationId < 1)) {
        return res.status(400).json({ message: "Invalid donation." });
    }
    try {
        return res.json(getRequestSuggestions(req.db, req.user.id, donationId));
    } catch (error) {
        console.error("Unable to find matching help requests:", error);
        return res.status(500).json({ message: "Unable to find matching help requests." });
    }
});

app.get("/api/matches", requireAuthentication, (req, res) => {
    try {
        const matches = req.db.prepare(`
            SELECT m.id,
                CASE WHEN m.declined_at IS NOT NULL THEN 'Declined' ELSE m.status END AS status,
                m.created_at, m.updated_at,
                d.item AS donation_item, d.category, d.quantity, d.locality,
                r.item AS request_item,
                CASE WHEN m.donor_id = ? THEN 'Donor' ELSE 'Requester' END AS current_role,
                CASE WHEN m.donor_id = ? THEN requester.name ELSE donor.name END AS counterparty_name,
                CASE WHEN m.donor_id = ? THEN m.donor_confirmed_at
                    ELSE m.requester_confirmed_at END AS current_confirmation
            FROM matches m
            JOIN donations d ON d.id = m.donation_id
            JOIN requests r ON r.id = m.request_id
            JOIN users donor ON donor.id = m.donor_id
            JOIN users requester ON requester.id = m.requester_id
            WHERE m.donor_id = ? OR m.requester_id = ?
            ORDER BY m.updated_at DESC, m.id DESC
        `).all(req.user.id, req.user.id, req.user.id, req.user.id, req.user.id);
        return res.json(matches);
    } catch (error) {
        console.error("Unable to load matches:", error);
        return res.status(500).json({ message: "Unable to load matches." });
    }
});

app.post("/api/matches", requireAuthentication, (req, res) => {
    const donationId = Number(req.body?.donationId);
    const requestId = Number(req.body?.requestId);
    if (!Number.isSafeInteger(donationId) || donationId < 1 ||
        !Number.isSafeInteger(requestId) || requestId < 1) {
        return res.status(400).json({ message: "Choose a valid donation and help request." });
    }

    try {
        const matchId = req.db.transaction(() => {
            const donation = req.db.prepare(`
                SELECT d.id, d.user_id, d.item, d.category, d.locality, d.status, d.moderation_status
                FROM donations d
                JOIN users donor ON donor.id = d.user_id AND donor.is_active = 1
                WHERE d.id = ?
            `).get(donationId);
            const request = req.db.prepare(`
                SELECT id, user_id, item, category, locality, status, moderation_status
                FROM requests WHERE id = ?
            `).get(requestId);

            if (!donation || !request ||
                donation.status !== "Available" ||
                request.status !== "Pending" ||
                donation.moderation_status !== "Visible" ||
                request.moderation_status !== "Visible" ||
                !donation.user_id ||
                donation.user_id === req.user.id ||
                request.user_id !== req.user.id) {
                throw Object.assign(new Error("This donation or request is no longer available."), {
                    statusCode: 409
                });
            }
            if (!canMatch(donation, request)) {
                throw Object.assign(new Error("This donation does not match the selected request."), {
                    statusCode: 400
                });
            }
            const wasDeclined = req.db.prepare(`
                SELECT 1 FROM matches
                WHERE donation_id = ? AND request_id = ? AND declined_at IS NOT NULL
            `).get(donationId, requestId);
            if (wasDeclined) {
                throw Object.assign(new Error("This donation request was already declined."), {
                    statusCode: 409
                });
            }

            const inserted = req.db.prepare(`
                INSERT INTO matches (donation_id, request_id, donor_id, requester_id, status)
                VALUES (?, ?, ?, ?, 'Requested')
            `).run(donationId, requestId, donation.user_id, req.user.id);
            const updated = req.db.prepare(`
                UPDATE donations SET status = 'Requested'
                WHERE id = ? AND status = 'Available'
            `).run(donationId);
            if (updated.changes !== 1) {
                throw Object.assign(new Error("This donation is no longer available."), {
                    statusCode: 409
                });
            }

            recordStatusEvent(req.db, inserted.lastInsertRowid, req.user.id, "Donation", "Available", "Requested");
            recordStatusEvent(req.db, inserted.lastInsertRowid, req.user.id, "Match", null, "Requested");
            createNotification(req.db, donation.user_id, "match_requested", {
                matchId: inserted.lastInsertRowid,
                item: donation.item
            });
            return inserted.lastInsertRowid;
        }).immediate();

        return res.status(201).json({
            message: "Your request was sent to the donor.",
            matchId
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ message: error.message });
        }
        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
            return res.status(409).json({ message: "This donation or request already has an active match." });
        }
        console.error("Unable to create match:", error);
        return res.status(500).json({ message: "Unable to create this match." });
    }
});

app.post("/api/matches/:matchId/accept", requireAuthentication, (req, res) => {
    const matchId = Number(req.params.matchId);
    if (!Number.isSafeInteger(matchId) || matchId < 1) {
        return res.status(400).json({ message: "Invalid match." });
    }

    try {
        req.db.transaction(() => {
            const match = req.db.prepare("SELECT * FROM matches WHERE id = ?").get(matchId);
            if (!match || match.donor_id !== req.user.id || match.status !== "Requested") {
                throw Object.assign(new Error("This match cannot be accepted by your account."), {
                    statusCode: 409
                });
            }

            const activeParticipants = req.db.prepare(`
                SELECT COUNT(*) AS count FROM users
                WHERE id IN (?, ?) AND is_active = 1
            `).get(match.donor_id, match.requester_id).count;
            if (activeParticipants !== 2) {
                throw Object.assign(new Error("The donation or request status has changed."), {
                    statusCode: 409
                });
            }

            const donation = req.db.prepare("SELECT status FROM donations WHERE id = ?").get(match.donation_id);
            const request = req.db.prepare("SELECT status FROM requests WHERE id = ?").get(match.request_id);
            if (donation?.status !== "Requested" || request?.status !== "Pending") {
                throw Object.assign(new Error("The donation or request status has changed."), {
                    statusCode: 409
                });
            }

            req.db.prepare(`
                UPDATE matches SET status = 'Accepted', updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND status = 'Requested'
            `).run(matchId);
            req.db.prepare("UPDATE donations SET status = 'Accepted' WHERE id = ?").run(match.donation_id);
            req.db.prepare("UPDATE requests SET status = 'Accepted' WHERE id = ?").run(match.request_id);
            recordStatusEvent(req.db, matchId, req.user.id, "Donation", "Requested", "Accepted");
            recordStatusEvent(req.db, matchId, req.user.id, "Request", "Pending", "Accepted");
            recordStatusEvent(req.db, matchId, req.user.id, "Match", "Requested", "Accepted");
            createNotification(req.db, match.requester_id, "match_accepted", { matchId });
        }).immediate();
        return res.json({ message: "Match accepted." });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ message: error.message });
        }
        console.error("Unable to accept match:", error);
        return res.status(500).json({ message: "Unable to accept this match." });
    }
});

app.post("/api/matches/:matchId/decline", requireAuthentication, (req, res) => {
    const matchId = Number(req.params.matchId);
    if (!Number.isSafeInteger(matchId) || matchId < 1) {
        return res.status(400).json({ message: "Invalid match." });
    }

    try {
        req.db.transaction(() => {
            const match = req.db.prepare("SELECT * FROM matches WHERE id = ?").get(matchId);
            if (!match || match.donor_id !== req.user.id || match.status !== "Requested") {
                throw Object.assign(new Error("This match cannot be declined by your account."), {
                    statusCode: 409
                });
            }

            const activeParticipants = req.db.prepare(`
                SELECT COUNT(*) AS count FROM users
                WHERE id IN (?, ?) AND is_active = 1
            `).get(match.donor_id, match.requester_id).count;
            const donation = req.db.prepare("SELECT status, item FROM donations WHERE id = ?").get(match.donation_id);
            const request = req.db.prepare("SELECT status FROM requests WHERE id = ?").get(match.request_id);
            if (activeParticipants !== 2 ||
                donation?.status !== "Requested" ||
                request?.status !== "Pending") {
                throw Object.assign(new Error("The donation or request status has changed."), {
                    statusCode: 409
                });
            }

            const declined = req.db.prepare(`
                UPDATE matches
                SET status = 'Cancelled', declined_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND donor_id = ? AND status = 'Requested'
            `).run(matchId, req.user.id);
            const releasedDonation = req.db.prepare(`
                UPDATE donations SET status = 'Available'
                WHERE id = ? AND status = 'Requested'
            `).run(match.donation_id);
            if (declined.changes !== 1 || releasedDonation.changes !== 1) {
                throw Object.assign(new Error("The donation or request status has changed."), {
                    statusCode: 409
                });
            }

            recordStatusEvent(req.db, matchId, req.user.id, "Donation", "Requested", "Available", "Declined by donor");
            recordStatusEvent(req.db, matchId, req.user.id, "Match", "Requested", "Declined");
            createNotification(req.db, match.requester_id, "match_declined", {
                matchId,
                item: donation.item
            });
        }).immediate();
        return res.json({ message: "Match declined.", status: "Declined" });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ message: error.message });
        }
        console.error("Unable to decline match:", error);
        return res.status(500).json({ message: "Unable to decline this match." });
    }
});

app.post("/api/matches/:matchId/cancel", requireAuthentication, (req, res) => {
    const matchId = Number(req.params.matchId);
    const note = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 250) : "";
    if (!Number.isSafeInteger(matchId) || matchId < 1) {
        return res.status(400).json({ message: "Invalid match." });
    }

    try {
        req.db.transaction(() => {
            const match = req.db.prepare("SELECT * FROM matches WHERE id = ?").get(matchId);
            if (!match ||
                ![match.donor_id, match.requester_id].includes(req.user.id) ||
                !["Requested", "Accepted"].includes(match.status)) {
                throw Object.assign(new Error("This match cannot be cancelled."), { statusCode: 409 });
            }
            const donation = req.db.prepare("SELECT status FROM donations WHERE id = ?").get(match.donation_id);
            const request = req.db.prepare("SELECT status FROM requests WHERE id = ?").get(match.request_id);

            req.db.prepare(`
                UPDATE matches SET status = 'Cancelled', updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND status IN ('Requested', 'Accepted')
            `).run(matchId);
            req.db.prepare(`
                UPDATE donations SET status = 'Available'
                WHERE id = ? AND status IN ('Requested', 'Accepted')
            `).run(match.donation_id);
            if (request?.status === "Accepted") {
                req.db.prepare("UPDATE requests SET status = 'Pending' WHERE id = ?").run(match.request_id);
                recordStatusEvent(req.db, matchId, req.user.id, "Request", "Accepted", "Pending", note || null);
            }
            recordStatusEvent(
                req.db,
                matchId,
                req.user.id,
                "Donation",
                donation?.status || null,
                "Available",
                note || null
            );
            recordStatusEvent(req.db, matchId, req.user.id, "Match", match.status, "Cancelled", note || null);
            const otherUserId = req.user.id === match.donor_id ? match.requester_id : match.donor_id;
            createNotification(req.db, otherUserId, "match_cancelled", { matchId });
        }).immediate();
        return res.json({
            message: "Match cancelled. The donation is available and the help request is pending again."
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ message: error.message });
        }
        console.error("Unable to cancel match:", error);
        return res.status(500).json({ message: "Unable to cancel this match." });
    }
});

app.post("/api/matches/:matchId/confirm-completion", requireAuthentication, (req, res) => {
    const matchId = Number(req.params.matchId);
    if (!Number.isSafeInteger(matchId) || matchId < 1) {
        return res.status(400).json({ message: "Invalid match." });
    }

    try {
        const completed = req.db.transaction(() => {
            const match = req.db.prepare("SELECT * FROM matches WHERE id = ?").get(matchId);
            if (!match ||
                ![match.donor_id, match.requester_id].includes(req.user.id) ||
                match.status !== "Accepted") {
                throw Object.assign(new Error("Only participants in an accepted match can confirm completion."), {
                    statusCode: 409
                });
            }

            const field = req.user.id === match.donor_id
                ? "donor_confirmed_at"
                : "requester_confirmed_at";
            if (match[field]) {
                throw Object.assign(new Error("Your completion confirmation was already recorded."), {
                    statusCode: 409
                });
            }
            req.db.prepare(`
                UPDATE matches
                SET ${field} = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND status = 'Accepted' AND ${field} IS NULL
            `).run(matchId);

            const updated = req.db.prepare("SELECT * FROM matches WHERE id = ?").get(matchId);
            if (!updated.donor_confirmed_at || !updated.requester_confirmed_at) {
                const otherUserId = req.user.id === match.donor_id
                    ? match.requester_id
                    : match.donor_id;
                createNotification(req.db, otherUserId, "completion_confirmation_needed", { matchId });
                return false;
            }

            req.db.prepare(`
                UPDATE matches SET status = 'Completed', updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND status = 'Accepted'
            `).run(matchId);
            req.db.prepare("UPDATE donations SET status = 'Completed' WHERE id = ?").run(match.donation_id);
            req.db.prepare("UPDATE requests SET status = 'Completed' WHERE id = ?").run(match.request_id);
            recordStatusEvent(req.db, matchId, req.user.id, "Donation", "Accepted", "Completed");
            recordStatusEvent(req.db, matchId, req.user.id, "Request", "Accepted", "Completed");
            recordStatusEvent(req.db, matchId, req.user.id, "Match", "Accepted", "Completed");
            createNotification(req.db, match.donor_id, "match_completed", { matchId });
            createNotification(req.db, match.requester_id, "match_completed", { matchId });
            return true;
        }).immediate();

        return res.json({
            completed,
            message: completed
                ? "Both participants confirmed. The exchange is complete."
                : "Your confirmation is saved. Completion awaits the other participant."
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ message: error.message });
        }
        console.error("Unable to confirm completion:", error);
        return res.status(500).json({ message: "Unable to confirm completion." });
    }
});

app.get("/api/matches/:matchId/events", requireAuthentication, (req, res) => {
    const matchId = Number(req.params.matchId);
    if (!Number.isSafeInteger(matchId) || matchId < 1) {
        return res.status(400).json({ message: "Invalid match." });
    }
    const match = req.db.prepare(`
        SELECT id FROM matches
        WHERE id = ? AND (donor_id = ? OR requester_id = ?)
    `).get(matchId, req.user.id, req.user.id);
    if (!match) {
        return res.status(404).json({ message: "Match not found." });
    }
    const events = req.db.prepare(`
        SELECT entity_type, from_status, to_status, note, created_at
        FROM status_events
        WHERE match_id = ?
        ORDER BY created_at, id
    `).all(matchId);
    return res.json(events);
});

app.get("/api/notifications", requireAuthentication, (req, res) => {
    const unreadOnly = req.query.unreadOnly === "true";
    try {
        const rows = req.db.prepare(`
            SELECT id, event_type, payload_json, is_read, created_at
            FROM notifications
            WHERE recipient_user_id = ? AND (? = 0 OR is_read = 0)
            ORDER BY created_at DESC, id DESC
            LIMIT 100
        `).all(req.user.id, unreadOnly ? 1 : 0);
        return res.json(rows.map(row => ({
            id: row.id,
            eventType: row.event_type,
            payload: JSON.parse(row.payload_json),
            isRead: Boolean(row.is_read),
            createdAt: row.created_at
        })));
    } catch (error) {
        console.error("Unable to load notifications:", error);
        return res.status(500).json({ message: "Unable to load notifications." });
    }
});

app.patch("/api/notifications/:notificationId/read", requireAuthentication, (req, res) => {
    const notificationId = Number(req.params.notificationId);
    if (!Number.isSafeInteger(notificationId) || notificationId < 1) {
        return res.status(400).json({ message: "Invalid notification." });
    }
    const result = req.db.prepare(`
        UPDATE notifications SET is_read = 1
        WHERE id = ? AND recipient_user_id = ?
    `).run(notificationId, req.user.id);
    if (result.changes !== 1) {
        return res.status(404).json({ message: "Notification not found." });
    }
    return res.json({ message: "Notification marked as read." });
});

app.patch("/api/notifications/read-all", requireAuthentication, (req, res) => {
    const result = req.db.prepare(`
        UPDATE notifications SET is_read = 1
        WHERE recipient_user_id = ? AND is_read = 0
    `).run(req.user.id);
    return res.json({ updated: result.changes });
});

app.get("/api/donations/:donationId/images/:imageId", (req, res) => {
    const donationId = Number(req.params.donationId);
    const imageId = Number(req.params.imageId);
    if (!Number.isSafeInteger(donationId) || !Number.isSafeInteger(imageId)) {
        return res.status(404).end();
    }

    const image = req.db.prepare(`
        SELECT i.storage_key, d.user_id, d.status, d.moderation_status
        FROM donation_images i
        JOIN donations d ON d.id = i.donation_id
        WHERE i.id = ? AND d.id = ?
    `).get(imageId, donationId);
    if (!image) {
        return res.status(404).end();
    }

    const sessionUserId = req.session.user?.id;
    const activeSessionUser = Number.isSafeInteger(sessionUserId)
        ? req.db.prepare("SELECT id FROM users WHERE id = ? AND is_active = 1").get(sessionUserId)
        : null;
    const activeOwner = image.user_id === null || Boolean(req.db.prepare(
        "SELECT id FROM users WHERE id = ? AND is_active = 1"
    ).get(image.user_id));
    const isPublic = activeOwner && image.status === "Available" && image.moderation_status === "Visible";
    const isOwner = Boolean(activeSessionUser) && image.user_id === sessionUserId;
    const isMatchParticipant = Boolean(activeSessionUser) && Boolean(req.db.prepare(`
        SELECT 1 FROM matches
        WHERE donation_id = ? AND status IN ('Requested', 'Accepted', 'Completed')
            AND (donor_id = ? OR requester_id = ?)
    `).get(donationId, sessionUserId, sessionUserId));
    if (!isPublic && !isOwner && !isMatchParticipant) {
        return res.status(404).end();
    }

    let imagePath;
    try {
        imagePath = resolveImagePath(image.storage_key);
    } catch (error) {
        console.error("Invalid stored donation image key:", error);
        return res.status(404).end();
    }
    res.type("image/webp").set("Cache-Control", "private, max-age=300");
    return res.sendFile(imagePath, error => {
        if (error && !res.headersSent) {
            return res.status(error.statusCode === 404 ? 404 : 500).end();
        }
    });
});

app.post("/api/reports", requireAuthentication, (req, res) => {
    const body = req.body || {};
    const donationId = body.donationId === undefined ? null : Number(body.donationId);
    const requestId = body.requestId === undefined ? null : Number(body.requestId);
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if ((donationId === null) === (requestId === null) ||
        (donationId !== null && (!Number.isSafeInteger(donationId) || donationId < 1)) ||
        (requestId !== null && (!Number.isSafeInteger(requestId) || requestId < 1)) ||
        reason.length < 5 || reason.length > 500) {
        return res.status(400).json({ message: "Choose one listing and provide a reason of 5-500 characters." });
    }

    try {
        const exists = donationId !== null
            ? req.db.prepare("SELECT 1 FROM donations WHERE id = ?").get(donationId)
            : req.db.prepare("SELECT 1 FROM requests WHERE id = ?").get(requestId);
        if (!exists) {
            return res.status(404).json({ message: "Listing not found." });
        }
        const report = req.db.prepare(`
            INSERT INTO moderation_reports (reporter_user_id, donation_id, request_id, reason)
            VALUES (?, ?, ?, ?)
        `).run(req.user.id, donationId, requestId, reason);
        return res.status(201).json({
            message: "Report submitted for review.",
            reportId: report.lastInsertRowid
        });
    } catch (error) {
        console.error("Unable to submit report:", error);
        return res.status(500).json({ message: "Unable to submit report." });
    }
});

app.get("/api/organisations", (req, res) => {
    const profiles = req.db.prepare(`
        SELECT p.display_name, p.description, p.locality
        FROM organisation_profiles p
        JOIN users u ON u.id = p.user_id AND u.is_active = 1
        WHERE p.verification_status = 'Verified'
        ORDER BY p.display_name COLLATE NOCASE
    `).all();
    return res.json(profiles);
});

app.get(
    "/api/organisation/profile",
    requireAuthentication,
    requireRole("Organisation"),
    (req, res) => {
        const profile = req.db.prepare(`
            SELECT display_name, description, locality, verification_status, updated_at
            FROM organisation_profiles
            WHERE user_id = ?
        `).get(req.user.id);
        return res.json(profile || null);
    }
);

app.put(
    "/api/organisation/profile",
    requireAuthentication,
    requireRole("Organisation"),
    (req, res) => {
        const { displayName, description = "", locality = "" } = req.body || {};
        if (typeof displayName !== "string" ||
            displayName.trim().length < 2 ||
            displayName.trim().length > 120 ||
            typeof description !== "string" ||
            description.trim().length > 2000 ||
            typeof locality !== "string" ||
            locality.trim().length > 120) {
            return res.status(400).json({ message: "Provide a valid organization name, description, and locality." });
        }

        try {
            req.db.prepare(`
                INSERT INTO organisation_profiles
                    (user_id, display_name, description, locality)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    display_name = excluded.display_name,
                    description = excluded.description,
                    locality = excluded.locality,
                    verification_status = 'Pending',
                    reviewed_by = NULL,
                    reviewed_at = NULL,
                    updated_at = CURRENT_TIMESTAMP
            `).run(
                req.user.id,
                displayName.trim(),
                description.trim(),
                locality.trim()
            );
            return res.json({ message: "Organization profile saved and sent for review." });
        } catch (error) {
            console.error("Unable to save organization profile:", error);
            return res.status(500).json({ message: "Unable to save organization profile." });
        }
    }
);

app.get("/api/admin/overview", requireAuthentication, requireRole("Admin"), (req, res) => {
    const overview = req.db.prepare(`
        SELECT
            (SELECT COUNT(*) FROM users) AS users,
            (SELECT COUNT(*) FROM users WHERE is_active = 1) AS activeUsers,
            (SELECT COUNT(*) FROM donations) AS donations,
            (SELECT COUNT(*) FROM requests) AS requests,
            (SELECT COUNT(*) FROM matches WHERE status = 'Completed') AS completedExchanges,
            (SELECT COUNT(*) FROM moderation_reports WHERE status = 'Open') AS openReports,
            (SELECT COUNT(*) FROM organisation_profiles
                WHERE verification_status = 'Pending') AS pendingOrganisations
    `).get();
    return res.json(overview);
});

app.get("/api/admin/users", requireAuthentication, requireRole("Admin"), (req, res) => {
    const users = req.db.prepare(`
        SELECT id, name, email, role, is_active, created_at
        FROM users
        ORDER BY id
        LIMIT 500
    `).all();
    return res.json(users);
});

app.patch(
    "/api/admin/users/:userId/active",
    requireAuthentication,
    requireRole("Admin"),
    (req, res) => {
        const userId = Number(req.params.userId);
        const { isActive } = req.body || {};
        if (!Number.isSafeInteger(userId) || userId < 1 || typeof isActive !== "boolean") {
            return res.status(400).json({ message: "Provide a valid user and active state." });
        }

        const target = req.db.prepare("SELECT id, role, is_active FROM users WHERE id = ?").get(userId);
        if (!target) {
            return res.status(404).json({ message: "User not found." });
        }
        if (!isActive && target.role === "Admin" &&
            req.db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'Admin' AND is_active = 1").get().count <= 1) {
            return res.status(409).json({ message: "At least one active administrator must remain." });
        }

        const updated = req.db.transaction(() => {
            req.db.prepare("UPDATE users SET is_active = ? WHERE id = ?").run(isActive ? 1 : 0, userId);
            recordAdminAction(req.db, req.user.id, "User", userId, isActive ? "activate" : "suspend");
        }).immediate();
        void updated;
        return res.json({ message: isActive ? "User activated." : "User suspended." });
    }
);

app.patch(
    "/api/admin/users/:userId/role",
    requireAuthentication,
    requireRole("Admin"),
    (req, res) => {
        const userId = Number(req.params.userId);
        const { role } = req.body || {};
        if (!Number.isSafeInteger(userId) || userId < 1 ||
            !["Individual", "Organisation", "Admin"].includes(role)) {
            return res.status(400).json({ message: "Choose a valid account role." });
        }

        const target = req.db.prepare("SELECT id, role FROM users WHERE id = ?").get(userId);
        if (!target) {
            return res.status(404).json({ message: "User not found." });
        }
        if (target.role === "Admin" && role !== "Admin" &&
            req.db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'Admin' AND is_active = 1").get().count <= 1) {
            return res.status(409).json({ message: "At least one active administrator must remain." });
        }
        req.db.transaction(() => {
            req.db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, userId);
            recordAdminAction(req.db, req.user.id, "User", userId, "change_role", {
                from: target.role,
                to: role
            });
        }).immediate();
        return res.json({ message: "User role updated." });
    }
);

app.get("/api/admin/listings", requireAuthentication, requireRole("Admin"), (req, res) => {
    const donations = req.db.prepare(`
        SELECT id, 'Donation' AS type, item, category, locality, status, moderation_status, created_at
        FROM donations ORDER BY id DESC LIMIT 500
    `).all();
    const requests = req.db.prepare(`
        SELECT id, 'Request' AS type, item, category, locality, status, moderation_status, created_at
        FROM requests ORDER BY id DESC LIMIT 500
    `).all();
    return res.json([...donations, ...requests].sort((a, b) => b.id - a.id));
});

app.patch(
    "/api/admin/listings/:type/:listingId/moderation",
    requireAuthentication,
    requireRole("Admin"),
    (req, res) => {
        const table = req.params.type === "donation"
            ? "donations"
            : req.params.type === "request"
                ? "requests"
                : null;
        const listingId = Number(req.params.listingId);
        const { moderationStatus } = req.body || {};
        if (!table || !Number.isSafeInteger(listingId) || listingId < 1 ||
            !["Visible", "Hidden"].includes(moderationStatus)) {
            return res.status(400).json({ message: "Provide a valid listing and moderation state." });
        }

        const updated = req.db.transaction(() => {
            const result = req.db.prepare(`
                UPDATE ${table} SET moderation_status = ? WHERE id = ?
            `).run(moderationStatus, listingId);
            if (result.changes !== 1) {
                throw Object.assign(new Error("Listing not found."), { statusCode: 404 });
            }
            recordAdminAction(
                req.db,
                req.user.id,
                req.params.type,
                listingId,
                "moderation",
                { moderationStatus }
            );
        }).immediate();
        void updated;
        return res.json({ message: `Listing is now ${moderationStatus.toLowerCase()}.` });
    }
);

app.get("/api/admin/reports", requireAuthentication, requireRole("Admin"), (req, res) => {
    const reports = req.db.prepare(`
        SELECT r.id, r.reason, r.status, r.created_at,
            d.item AS donation_item, q.item AS request_item,
            reporter.name AS reporter_name
        FROM moderation_reports r
        LEFT JOIN donations d ON d.id = r.donation_id
        LEFT JOIN requests q ON q.id = r.request_id
        LEFT JOIN users reporter ON reporter.id = r.reporter_user_id
        WHERE r.status = 'Open'
        ORDER BY r.created_at
        LIMIT 500
    `).all();
    return res.json(reports);
});

app.patch(
    "/api/admin/reports/:reportId",
    requireAuthentication,
    requireRole("Admin"),
    (req, res) => {
        const reportId = Number(req.params.reportId);
        const { status } = req.body || {};
        if (!Number.isSafeInteger(reportId) || reportId < 1 ||
            !["Reviewed", "Dismissed", "Actioned"].includes(status)) {
            return res.status(400).json({ message: "Provide a valid report status." });
        }
        const updated = req.db.transaction(() => {
            const result = req.db.prepare(`
                UPDATE moderation_reports
                SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
                WHERE id = ? AND status = 'Open'
            `).run(status, req.user.id, reportId);
            if (result.changes !== 1) {
                return false;
            }
            recordAdminAction(req.db, req.user.id, "Report", reportId, "review", { status });
            return true;
        }).immediate();
        if (!updated) {
            return res.status(404).json({ message: "Open report not found." });
        }
        return res.json({ message: "Report reviewed." });
    }
);

app.get("/api/admin/organisations", requireAuthentication, requireRole("Admin"), (req, res) => {
    const profiles = req.db.prepare(`
        SELECT p.user_id, p.display_name, p.description, p.locality,
            p.verification_status, p.created_at, u.email
        FROM organisation_profiles p
        JOIN users u ON u.id = p.user_id
        WHERE p.verification_status = 'Pending'
        ORDER BY p.created_at
    `).all();
    return res.json(profiles);
});

app.patch(
    "/api/admin/organisations/:userId/verification",
    requireAuthentication,
    requireRole("Admin"),
    (req, res) => {
        const userId = Number(req.params.userId);
        const { verificationStatus } = req.body || {};
        if (!Number.isSafeInteger(userId) || userId < 1 ||
            !["Verified", "Rejected"].includes(verificationStatus)) {
            return res.status(400).json({ message: "Provide a valid organization review result." });
        }
        const updated = req.db.transaction(() => {
            const result = req.db.prepare(`
                UPDATE organisation_profiles
                SET verification_status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = ?
            `).run(verificationStatus, req.user.id, userId);
            if (result.changes !== 1) {
                return false;
            }
            recordAdminAction(
                req.db,
                req.user.id,
                "Organisation",
                userId,
                "verification",
                { verificationStatus }
            );
            return true;
        }).immediate();
        if (!updated) {
            return res.status(404).json({ message: "Organization profile not found." });
        }
        return res.json({ message: `Organization ${verificationStatus.toLowerCase()}.` });
    }
);

app.get("/api/admin/audit-log", requireAuthentication, requireRole("Admin"), (req, res) => {
    const rows = req.db.prepare(`
        SELECT id, target_type, target_id, action, details_json, created_at
        FROM admin_audit_log
        ORDER BY created_at DESC, id DESC
        LIMIT 200
    `).all();
    return res.json(rows.map(row => ({
        id: row.id,
        targetType: row.target_type,
        targetId: row.target_id,
        action: row.action,
        details: JSON.parse(row.details_json),
        createdAt: row.created_at
    })));
});

app.use((error, req, res, next) => {
    if (res.headersSent) {
        return next(error);
    }
    if (error.statusCode === 403) {
        return res.status(403).json({ message: error.message });
    }
    if (error instanceof ImageValidationError) {
        return res.status(400).json({ message: error.message });
    }
    if (error.name === "MulterError") {
        const message = error.code === "LIMIT_FILE_SIZE"
            ? `Each image must be no larger than ${MAX_IMAGE_BYTES / (1024 * 1024)} MB.`
            : "Upload no more than three images per donation.";
        return res.status(400).json({ message });
    }
    if (error.type === "entity.parse.failed") {
        return res.status(400).json({ message: "Request body must contain valid JSON." });
    }

    console.error("Unhandled API error:", error);
    return res.status(500).json({ message: "An unexpected server error occurred." });
});

// Start server
const server = app.listen(PORT, () => {
    console.log(`CareConnect server running at http://localhost:${PORT}`);
});
const shutdown = createGracefulShutdown({
    server,
    sessionStore,
    db,
    logger: console
});
registerShutdownSignals(shutdown);
