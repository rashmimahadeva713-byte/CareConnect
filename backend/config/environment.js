function parsePort(value) {
    if (value === undefined || value === "") {
        return 3001;
    }
    const port = Number(value);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("PORT must be an integer between 1 and 65535.");
    }
    return port;
}

function parseOrigins(value) {
    if (!value) {
        return [];
    }
    return value.split(",").map(origin => origin.trim()).filter(Boolean);
}

function validateOrigin(origin, isProduction) {
    let parsed;
    try {
        parsed = new URL(origin);
    } catch {
        throw new Error(`Invalid CLIENT_ORIGINS entry: ${origin}`);
    }
    if (parsed.username || parsed.password || parsed.pathname !== "/" ||
        parsed.search || parsed.hash) {
        throw new Error(`Invalid CLIENT_ORIGINS entry: ${origin}`);
    }
    if (parsed.protocol !== "https:" && isProduction) {
        throw new Error("Production CLIENT_ORIGINS entries must use HTTPS.");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error(`Invalid CLIENT_ORIGINS entry: ${origin}`);
    }
    if (origin.includes("*")) {
        throw new Error("Wildcards are not allowed in CLIENT_ORIGINS.");
    }
    return parsed.origin;
}

function parseProxyTrust(value, isProduction) {
    if (value === undefined || value === "") {
        if (isProduction) {
            throw new Error("TRUST_PROXY must be configured in production.");
        }
        return 0;
    }
    if (!/^[0-3]$/.test(value)) {
        throw new Error("TRUST_PROXY must be an integer from 0 to 3.");
    }
    const trust = Number(value);
    if (isProduction && trust < 1) {
        throw new Error("TRUST_PROXY must be at least 1 in production.");
    }
    return trust;
}

function parseBoolean(value, name, defaultValue) {
    if (value === undefined || value === "") {
        return defaultValue;
    }
    if (value === "true") {
        return true;
    }
    if (value === "false") {
        return false;
    }
    throw new Error(`${name} must be true or false.`);
}

function validateEnvironment(env = process.env) {
    const isProduction = env.NODE_ENV === "production";
    const isTest = env.NODE_ENV === "test";
    const port = parsePort(env.PORT);
    const sessionSecret = env.SESSION_SECRET;

    if (isProduction) {
        if (!env.SESSION_SECRET) {
            throw new Error("SESSION_SECRET must be set in production.");
        }
        if (env.SESSION_SECRET.length < 32 ||
            /replace|example|change-me/i.test(env.SESSION_SECRET)) {
            throw new Error("SESSION_SECRET must be at least 32 characters and use a unique production value.");
        }
    }

    const configuredOrigins = parseOrigins(env.CLIENT_ORIGINS);
    if (isProduction && configuredOrigins.length === 0) {
        throw new Error("CLIENT_ORIGINS must contain at least one deployed frontend origin in production.");
    }
    const allowedOrigins = configuredOrigins.map(origin =>
        validateOrigin(origin, isProduction)
    );

    const sessionCookieMaxAge = env.SESSION_COOKIE_MAX_AGE_MS === undefined
        ? 60 * 60 * 1000
        : Number(env.SESSION_COOKIE_MAX_AGE_MS);
    if (!Number.isSafeInteger(sessionCookieMaxAge) ||
        sessionCookieMaxAge < 60_000 ||
        sessionCookieMaxAge > 7 * 24 * 60 * 60 * 1000) {
        throw new Error("SESSION_COOKIE_MAX_AGE_MS must be a safe integer between 60000 and 604800000.");
    }

    const sameSite = (env.SESSION_COOKIE_SAME_SITE || "lax").toLowerCase();
    if (!["lax", "strict", "none"].includes(sameSite)) {
        throw new Error("SESSION_COOKIE_SAME_SITE must be lax, strict, or none.");
    }
    const secure = parseBoolean(
        env.SESSION_COOKIE_SECURE,
        "SESSION_COOKIE_SECURE",
        isProduction
    );
    if (isProduction && !secure) {
        throw new Error("SESSION_COOKIE_SECURE must be true in production.");
    }
    if (sameSite === "none" && !secure) {
        throw new Error("SESSION_COOKIE_SAME_SITE=none requires a secure cookie.");
    }

    const trustProxy = parseProxyTrust(env.TRUST_PROXY, isProduction);

    return {
        isProduction,
        isTest,
        port,
        sessionSecret,
        allowedOrigins,
        sessionCookieMaxAge,
        sameSite,
        secure,
        trustProxy
    };
}

module.exports = { validateEnvironment };
