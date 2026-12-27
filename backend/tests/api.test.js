const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const sharp = require("sharp");

const serverPath = path.join(__dirname, "..", "server.js");
let backendProcess;
let baseUrl;
let databasePath;
let testDirectory;
let backendOutput = "";

async function getAvailablePort() {
    return new Promise((resolve, reject) => {
        const listener = net.createServer();
        listener.once("error", reject);
        listener.listen(0, "127.0.0.1", () => {
            const { port } = listener.address();
            listener.close(error => {
                if (error) {
                    reject(error);
                    return;
                }

                resolve(port);
            });
        });
    });
}

function wait(milliseconds) {
    return new Promise(resolve => setTimeout(resolve, milliseconds));
}

async function request(endpoint, { method = "GET", body, cookie, language = "en" } = {}) {
    const response = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: {
            Origin: "http://localhost:5173",
            "Accept-Language": language,
            ...(body ? { "Content-Type": "application/json" } : {}),
            ...(cookie ? { Cookie: cookie } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10000)
    });

    let result
    try {
        result = await response.json()
    } catch {
        result = null
    }

    return { response, result };
}

async function requestMultipart(endpoint, { formData, cookie } = {}) {
    const response = await fetch(`${baseUrl}${endpoint}`, {
        method: "POST",
        headers: {
            Origin: "http://localhost:5173",
            ...(cookie ? { Cookie: cookie } : {})
        },
        body: formData,
        signal: AbortSignal.timeout(10000)
    });
    let result;
    try {
        result = await response.json();
    } catch {
        result = null;
    }
    return { response, result };
}

function donationForm({ item, locality = "Shared test locality", latitude, longitude, images = [] }) {
    const form = new FormData();
    form.set("item", item);
    form.set("category", "Food");
    form.set("quantity", "2 kits");
    form.set("locality", locality);
    if (latitude !== undefined) form.set("approxLatitude", String(latitude));
    if (longitude !== undefined) form.set("approxLongitude", String(longitude));
    for (const [index, image] of images.entries()) {
        form.append("images", new Blob([image.buffer], { type: image.type }), `image-${index}.png`);
    }
    return form;
}

async function registerAndLogin(label, role = "Individual") {
    const email = `${label}-${crypto.randomUUID()}@example.test`;
    const password = "TestPassword123!";
    const registration = await request("/api/register", {
        method: "POST",
        body: {
            name: `CareConnect ${label}`,
            email,
            password,
            role
        }
    });

    assert.equal(registration.response.status, 201);
    const userId = registration.result.user.id;
    const login = await request("/api/login", {
        method: "POST",
        body: { email, password }
    });

    assert.equal(login.response.status, 200);
    const cookie = login.response.headers.get("set-cookie")?.split(";", 1)[0];
    assert.ok(cookie);

    return { email, password, userId, cookie };
}

before(async () => {
    testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "careconnect-api-test-"));
    databasePath = path.join(testDirectory, "test.db");
    baseUrl = `http://127.0.0.1:${await getAvailablePort()}`;
    backendProcess = spawn(process.execPath, [serverPath], {
        cwd: path.join(__dirname, "..", ".."),
        env: {
            ...process.env,
            PORT: baseUrl.split(":").pop(),
            DATABASE_PATH: databasePath,
            UPLOAD_DIR: path.join(testDirectory, "uploads"),
            SESSION_SECRET: "careconnect-test-session-secret",
            NODE_ENV: "test"
        },
        stdio: ["ignore", "pipe", "pipe"]
    });
    backendProcess.stdout.on("data", chunk => {
        backendOutput += chunk.toString();
    });
    backendProcess.stderr.on("data", chunk => {
        backendOutput += chunk.toString();
    });

    for (let attempt = 0; attempt < 50; attempt += 1) {
        if (backendProcess.exitCode !== null) {
            throw new Error(`Test backend exited early:\n${backendOutput}`);
        }

        try {
            const response = await fetch(`${baseUrl}/`, {
                signal: AbortSignal.timeout(1000)
            });
            if (response.ok) {
                return;
            }
        } catch {
          await wait(100);
        }
    }

    throw new Error(`Test backend did not become ready:\n${backendOutput}`);
});

test("registration normalizes and persists a new account that can immediately log in", async () => {
    const email = `  Fresh.User-${crypto.randomUUID()}@Example.Test  `;
    const normalizedEmail = email.trim().toLowerCase();
    const password = "FreshTestPassword123!";
    const registration = await request("/api/register", {
        method: "POST",
        body: {
            name: "Fresh Test User",
            email,
            password,
            role: "Individual"
        }
    });

    assert.equal(registration.response.status, 201);
    const testDatabase = new Database(databasePath, { readonly: true });
    const persistedUser = testDatabase.prepare(`
        SELECT id, email, password, is_active
        FROM users
        WHERE email = ?
    `).get(normalizedEmail);
    testDatabase.close();
    assert.ok(persistedUser);
    assert.equal(persistedUser.id, registration.result.user.id);
    assert.equal(persistedUser.email, normalizedEmail);
    assert.equal(persistedUser.is_active, 1);
    assert.equal(await bcrypt.compare(password, persistedUser.password), true);

    const login = await request("/api/login", {
        method: "POST",
        body: { email: ` ${normalizedEmail.toUpperCase()} `, password }
    });
    assert.equal(login.response.status, 200);
    const cookie = login.response.headers.get("set-cookie")?.split(";", 1)[0];
    assert.ok(cookie);
    const session = await request("/api/session", { cookie });
    assert.equal(session.response.status, 200);
    assert.equal(session.result.user.id, persistedUser.id);
});

after(async () => {
    if (backendProcess && backendProcess.exitCode === null) {
        backendProcess.kill();
        await new Promise(resolve => backendProcess.once("exit", resolve));
    }

    if (testDirectory && fs.existsSync(testDirectory)) {
        fs.rmSync(testDirectory, { recursive: true, force: true });
    }
});

test("authenticated APIs isolate activity and persist contact submissions", async () => {
    const firstUser = await registerAndLogin("first");
    const secondUser = await registerAndLogin("second");

    const invalidRegistration = await request("/api/register", {
        method: "POST",
        body: {
            name: "",
            email: "invalid",
            password: "short",
            role: "Individual"
        }
    });
    assert.equal(invalidRegistration.response.status, 400);
    const publicAdminRegistration = await request("/api/register", {
        method: "POST",
        body: {
            name: "Unprivileged Admin",
            email: `admin-${crypto.randomUUID()}@example.test`,
            password: "TestPassword123!",
            role: "Admin"
        }
    });
    assert.equal(publicAdminRegistration.response.status, 400);
    const localizedLoginError = await request("/api/login", {
        method: "POST",
        language: "kn",
        body: { email: "missing@example.test", password: "WrongPassword123!" }
    });
    assert.equal(localizedLoginError.response.status, 401);
    assert.equal(localizedLoginError.result.message, "ಇಮೇಲ್ ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ತಪ್ಪಾಗಿದೆ.");

    const anonymousDonationHistory = await request("/api/donations");
    const anonymousRequestHistory = await request("/api/requests");
    assert.equal(anonymousDonationHistory.response.status, 401);
    assert.equal(anonymousRequestHistory.response.status, 401);
    const anonymousDonation = await request("/api/donations", {
        method: "POST",
        body: {
            item: "Anonymous donation",
            category: "Food",
            quantity: "1",
            locality: "North"
        }
    });
    const anonymousRequest = await request("/api/requests", {
        method: "POST",
        body: {
            item: "Anonymous request",
            category: "Food",
            quantity: "1",
            locality: "North"
        }
    });
    assert.equal(anonymousDonation.response.status, 401);
    assert.equal(anonymousRequest.response.status, 401);

    const invalidDonation = await request("/api/donations", {
        method: "POST",
        cookie: firstUser.cookie,
        body: {
            category: "Food",
            item: " ",
            quantity: "1",
            locality: "North"
        }
    });
    assert.equal(invalidDonation.response.status, 400);

    const invalidRequest = await request("/api/requests", {
        method: "POST",
        cookie: firstUser.cookie,
        body: {
            category: "Invalid",
            item: "Blanket",
            quantity: "1",
            locality: "North"
        }
    });
    assert.equal(invalidRequest.response.status, 400);

    const firstDonation = await request("/api/donations", {
        method: "POST",
        cookie: firstUser.cookie,
        body: {
            category: "Food",
            item: "First user's groceries",
            quantity: "2 kits",
            locality: "North"
        }
    });
    const firstRequest = await request("/api/requests", {
        method: "POST",
        cookie: firstUser.cookie,
        body: {
            category: "Education",
            item: "First user's books",
            quantity: "3 books",
            locality: "North"
        }
    });
    const secondDonation = await request("/api/donations", {
        method: "POST",
        cookie: secondUser.cookie,
        body: {
            category: "Clothing",
            item: "Second user's coat",
            quantity: "1 coat",
            locality: "South"
        }
    });
    const secondRequest = await request("/api/requests", {
        method: "POST",
        cookie: secondUser.cookie,
        body: {
            category: "Shelter Essentials",
            item: "Second user's bedding",
            quantity: "1 set",
            locality: "South"
        }
    });

    assert.equal(firstDonation.response.status, 201);
    assert.equal(firstRequest.response.status, 201);
    assert.equal(secondDonation.response.status, 201);
    assert.equal(secondRequest.response.status, 201);

    const firstHistory = await Promise.all([
        request(`/api/donations?userId=${secondUser.userId}`, { cookie: firstUser.cookie }),
        request(`/api/requests?userId=${secondUser.userId}`, { cookie: firstUser.cookie })
    ]);
    const secondHistory = await Promise.all([
        request("/api/donations", { cookie: secondUser.cookie }),
        request("/api/requests", { cookie: secondUser.cookie })
    ]);

    assert.deepEqual(firstHistory[0].result.map(record => record.item), ["First user's groceries"]);
    assert.deepEqual(firstHistory[1].result.map(record => record.item), ["First user's books"]);
    assert.deepEqual(secondHistory[0].result.map(record => record.item), ["Second user's coat"]);
    assert.deepEqual(secondHistory[1].result.map(record => record.item), ["Second user's bedding"]);
    for (const response of [...firstHistory, ...secondHistory]) {
        assert.equal(response.response.status, 200);
        assert.ok(response.result[0].status);
        assert.ok(response.result[0].created_at);
        assert.equal(Object.hasOwn(response.result[0], "user_id"), false);
    }

    const publicListings = await request("/api/explore/donations");
    assert.equal(publicListings.response.status, 200);
    assert.equal(publicListings.result.length, 2);
    assert.equal(Object.hasOwn(publicListings.result[0], "user_id"), false);

    const invalidContact = await request("/api/contact", {
        method: "POST",
        body: { name: "A", email: "not-an-email", subject: "", message: "" }
    });
    assert.equal(invalidContact.response.status, 400);

    const contact = await request("/api/contact", {
        method: "POST",
        body: {
            name: "CareConnect Test",
            email: "careconnect-test@example.test",
            subject: "Test message",
            message: "This message verifies contact persistence."
        }
    });
    assert.equal(contact.response.status, 201);

    const testDatabase = new Database(databasePath, { readonly: true });
    const persistedContact = testDatabase.prepare(`
        SELECT name, email, subject, message
        FROM contact_messages
        WHERE email = ?
    `).get("careconnect-test@example.test");
    const persistedDonation = testDatabase.prepare(
        "SELECT user_id FROM donations WHERE id = ?"
    ).get(firstDonation.result.donationId);
    const persistedRequest = testDatabase.prepare(
        "SELECT user_id FROM requests WHERE id = ?"
    ).get(firstRequest.result.requestId);
    testDatabase.close();

    assert.equal(persistedContact.subject, "Test message");
    assert.equal(persistedDonation.user_id, firstUser.userId);
    assert.equal(persistedRequest.user_id, firstUser.userId);

    const resetRequest = await request("/api/password-reset/request", {
        method: "POST",
        body: { email: firstUser.email }
    });
    assert.equal(resetRequest.response.status, 200);
    assert.ok(resetRequest.result.demoResetToken);

    const resetConfirmation = await request("/api/password-reset/confirm", {
        method: "POST",
        body: {
            token: resetRequest.result.demoResetToken,
            newPassword: "UpdatedPassword123!"
        }
    });
    assert.equal(resetConfirmation.response.status, 200);

    const logout = await request("/api/logout", {
        method: "POST",
        cookie: firstUser.cookie
    });
    assert.equal(logout.response.status, 200);
    const sessionAfterLogout = await request("/api/session", { cookie: firstUser.cookie });
    assert.equal(sessionAfterLogout.response.status, 401);
});

test("matches enforce ownership, notify participants, support cancellation, and complete only after both confirmations", async () => {
    const donor = await registerAndLogin("match-donor");
    const requester = await registerAndLogin("match-requester");
    const unrelated = await registerAndLogin("match-unrelated");
    const item = `Winter kit ${crypto.randomUUID()}`;
    const locality = `East ${crypto.randomUUID()}`;

    const earlierRequest = await request("/api/requests", {
        method: "POST",
        cookie: requester.cookie,
        body: {
            item: item.toLowerCase(),
            category: "Clothing",
            quantity: "1 kit",
            locality: locality.toUpperCase()
        }
    });
    assert.equal(earlierRequest.response.status, 201);

    const donation = await request("/api/donations", {
        method: "POST",
        cookie: donor.cookie,
        body: { item, category: "Clothing", quantity: "2 kits", locality }
    });
    assert.equal(donation.response.status, 201);

    const unmatchedRequest = await request("/api/requests", {
        method: "POST",
        cookie: requester.cookie,
        body: {
            item: item.toLowerCase(),
            category: "Food",
            quantity: "1 kit",
            locality: locality.toUpperCase()
        }
    });
    assert.equal(unmatchedRequest.response.status, 201);

    const requesterMatchNotices = await request("/api/notifications?unreadOnly=true", {
        cookie: requester.cookie
    });
    const donationFoundNotice = requesterMatchNotices.result.find(notification =>
        notification.eventType === "donation_match_found"
    );
    assert.ok(donationFoundNotice);
    assert.equal(donationFoundNotice.payload.donationId, donation.result.donationId);
    assert.equal(donationFoundNotice.payload.requestId, earlierRequest.result.requestId);

    const helpRequest = await request("/api/requests", {
        method: "POST",
        cookie: requester.cookie,
        body: {
            item: item.toLowerCase(),
            category: "Clothing",
            quantity: "1 kit",
            locality: locality.toUpperCase()
        }
    });
    assert.equal(helpRequest.response.status, 201);

    const donorSuggestions = await request("/api/notifications?unreadOnly=true", {
        cookie: donor.cookie
    });
    const requestFoundNotice = donorSuggestions.result.find(notification =>
        notification.eventType === "request_match_found"
    );
    assert.ok(requestFoundNotice);
    assert.equal(requestFoundNotice.payload.donationId, donation.result.donationId);
    assert.equal(requestFoundNotice.payload.requestId, helpRequest.result.requestId);

    const donorRequestSuggestions = await request("/api/matches/request-suggestions", {
        cookie: donor.cookie
    });
    assert.equal(donorRequestSuggestions.response.status, 200);
    const matchingRequest = donorRequestSuggestions.result.find(suggestion =>
        suggestion.requestId === helpRequest.result.requestId
    );
    assert.ok(matchingRequest);
    assert.equal(matchingRequest.donationId, donation.result.donationId);
    assert.equal(Object.hasOwn(matchingRequest, "requesterId"), false);
    assert.equal(Object.hasOwn(matchingRequest, "requesterName"), false);
    assert.equal(Object.hasOwn(matchingRequest, "email"), false);

    const suggestions = await request(
        `/api/matches/suggestions?requestId=${helpRequest.result.requestId}`,
        { cookie: requester.cookie }
    );
    assert.equal(suggestions.response.status, 200, backendOutput);
    assert.equal(suggestions.result.length, 1);
    assert.equal(suggestions.result[0].donationId, donation.result.donationId);
    const unmatchedSuggestions = await request(
        `/api/matches/suggestions?requestId=${unmatchedRequest.result.requestId}`,
        { cookie: requester.cookie }
    );
    assert.deepEqual(unmatchedSuggestions.result, []);

    const invalidLocation = await request("/api/requests", {
        method: "POST",
        cookie: requester.cookie,
        body: {
            item: "invalid location",
            category: "Food",
            quantity: "1",
            locality,
            approxLatitude: true,
            approxLongitude: 20
        }
    });
    assert.equal(invalidLocation.response.status, 400);

    const anonymousMatch = await request("/api/matches", {
        method: "POST",
        body: {
            donationId: donation.result.donationId,
            requestId: helpRequest.result.requestId
        }
    });
    assert.equal(anonymousMatch.response.status, 401);

    const createMatch = () => request("/api/matches", {
        method: "POST",
        cookie: requester.cookie,
        body: {
            donationId: donation.result.donationId,
            requestId: helpRequest.result.requestId
        }
    });
    const firstMatch = await createMatch();
    assert.equal(firstMatch.response.status, 201);
    const duplicateActiveMatch = await createMatch();
    assert.equal(duplicateActiveMatch.response.status, 409);
    const activeDonorSuggestions = await request("/api/matches/request-suggestions", {
        cookie: donor.cookie
    });
    const activeMatchingRequest = activeDonorSuggestions.result.find(suggestion =>
        suggestion.requestId === helpRequest.result.requestId
    );
    assert.equal(activeMatchingRequest.matchStatus, "Requested");
    const requestedDonation = await request("/api/donations", { cookie: donor.cookie });
    assert.equal(requestedDonation.result[0].status, "Requested");
    const firstTimeline = await request(`/api/matches/${firstMatch.result.matchId}/events`, {
        cookie: donor.cookie
    });
    assert.equal(firstTimeline.response.status, 200);
    assert.deepEqual(
        firstTimeline.result.map(event => [event.entity_type, event.from_status, event.to_status]),
        [
            ["Donation", "Available", "Requested"],
            ["Match", null, "Requested"]
        ]
    );
    for (let index = 1; index < firstTimeline.result.length; index += 1) {
        assert.ok(
            Date.parse(firstTimeline.result[index - 1].created_at) <=
            Date.parse(firstTimeline.result[index].created_at)
        );
    }
    const anonymousNotifications = await request("/api/notifications?unreadOnly=true");
    assert.equal(anonymousNotifications.response.status, 401);
    const privateEvents = await request(`/api/matches/${firstMatch.result.matchId}/events`, {
        cookie: unrelated.cookie
    });
    assert.equal(privateEvents.response.status, 404);
    const requesterEvents = await request(`/api/matches/${firstMatch.result.matchId}/events`, {
        cookie: requester.cookie
    });
    assert.equal(requesterEvents.response.status, 200);

    const donorNotifications = await request("/api/notifications?unreadOnly=true", {
        cookie: donor.cookie
    });
    assert.equal(donorNotifications.response.status, 200);
    const requestedNotice = donorNotifications.result.find(notification =>
        notification.eventType === "match_requested"
    );
    assert.ok(requestedNotice);
    const ownRead = await request(`/api/notifications/${requestedNotice.id}/read`, {
        method: "PATCH",
        cookie: donor.cookie
    });
    assert.equal(ownRead.response.status, 200);
    const donorReadHistory = await request("/api/notifications", {
        cookie: donor.cookie
    });
    assert.equal(
        donorReadHistory.result.find(notification => notification.id === requestedNotice.id).isRead,
        true
    );
    const unrelatedNotifications = await request("/api/notifications?unreadOnly=true", {
        cookie: unrelated.cookie
    });
    assert.deepEqual(unrelatedNotifications.result, []);
    const deniedRead = await request(
        `/api/notifications/${donorNotifications.result[0].id}/read`,
        { method: "PATCH", cookie: unrelated.cookie }
    );
    assert.equal(deniedRead.response.status, 404);

    const requesterCannotAccept = await request(
        `/api/matches/${firstMatch.result.matchId}/accept`,
        { method: "POST", cookie: requester.cookie }
    );
    assert.equal(requesterCannotAccept.response.status, 409);
    const prematureConfirmation = await request(
        `/api/matches/${firstMatch.result.matchId}/confirm-completion`,
        { method: "POST", cookie: requester.cookie }
    );
    assert.equal(prematureConfirmation.response.status, 409);

    const accept = await request(`/api/matches/${firstMatch.result.matchId}/accept`, {
        method: "POST",
        cookie: donor.cookie
    });
    assert.equal(accept.response.status, 200);
    const acceptedDonation = await request("/api/donations", { cookie: donor.cookie });
    const acceptedRequest = await request("/api/requests", { cookie: requester.cookie });
    assert.equal(acceptedDonation.result[0].status, "Accepted");
    assert.equal(acceptedRequest.result[0].status, "Accepted");
    const duplicateAccept = await request(
        `/api/matches/${firstMatch.result.matchId}/accept`,
        { method: "POST", cookie: donor.cookie }
    );
    assert.equal(duplicateAccept.response.status, 409);
    const cancel = await request(`/api/matches/${firstMatch.result.matchId}/cancel`, {
        method: "POST",
        cookie: requester.cookie,
        body: { reason: "Plans changed" }
    });
    assert.equal(cancel.response.status, 200);
    const cancelledNotifications = await request("/api/notifications?unreadOnly=true", {
        cookie: donor.cookie
    });
    assert.ok(cancelledNotifications.result.some(notification =>
        notification.eventType === "match_cancelled" &&
        notification.payload.matchId === firstMatch.result.matchId
    ));
    const cancelledTimeline = await request(`/api/matches/${firstMatch.result.matchId}/events`, {
        cookie: requester.cookie
    });
    assert.equal(cancelledTimeline.response.status, 200);
    assert.equal(cancelledTimeline.result.at(-1).to_status, "Cancelled");
    for (let index = 1; index < cancelledTimeline.result.length; index += 1) {
        assert.ok(
            Date.parse(cancelledTimeline.result[index - 1].created_at) <=
            Date.parse(cancelledTimeline.result[index].created_at)
        );
    }

    const restoredDonation = await request("/api/donations", { cookie: donor.cookie });
    const restoredRequest = await request("/api/requests", { cookie: requester.cookie });
    assert.equal(restoredDonation.result[0].status, "Available");
    assert.equal(restoredRequest.result[0].status, "Pending");

    const secondMatch = await createMatch();
    assert.equal(secondMatch.response.status, 201);
    const secondAccept = await request(`/api/matches/${secondMatch.result.matchId}/accept`, {
        method: "POST",
        cookie: donor.cookie
    });
    assert.equal(secondAccept.response.status, 200);
    const unrelatedConfirmation = await request(
        `/api/matches/${secondMatch.result.matchId}/confirm-completion`,
        { method: "POST", cookie: unrelated.cookie }
    );
    assert.equal(unrelatedConfirmation.response.status, 409);

    const firstConfirmation = await request(
        `/api/matches/${secondMatch.result.matchId}/confirm-completion`,
        { method: "POST", cookie: donor.cookie }
    );
    assert.equal(firstConfirmation.response.status, 200);
    assert.equal(firstConfirmation.result.completed, false);
    const confirmationNeeded = await request("/api/notifications?unreadOnly=true", {
        cookie: requester.cookie
    });
    assert.ok(confirmationNeeded.result.some(notification =>
        notification.eventType === "completion_confirmation_needed" &&
        notification.payload.matchId === secondMatch.result.matchId
    ));
    const duplicateConfirmation = await request(
        `/api/matches/${secondMatch.result.matchId}/confirm-completion`,
        { method: "POST", cookie: donor.cookie }
    );
    assert.equal(duplicateConfirmation.response.status, 409);
    const secondConfirmation = await request(
        `/api/matches/${secondMatch.result.matchId}/confirm-completion`,
        { method: "POST", cookie: requester.cookie }
    );
    assert.equal(secondConfirmation.response.status, 200);
    assert.equal(secondConfirmation.result.completed, true);

    const completedRecords = await Promise.all([
        request("/api/donations", { cookie: donor.cookie }),
        request("/api/requests", { cookie: requester.cookie }),
        request("/api/matches", { cookie: requester.cookie })
    ]);
    assert.equal(completedRecords[0].result[0].status, "Completed");
    assert.equal(completedRecords[1].result[0].status, "Completed");
    assert.equal(completedRecords[2].result[0].status, "Completed");
    const completedTimeline = await request(`/api/matches/${secondMatch.result.matchId}/events`, {
        cookie: requester.cookie
    });
    assert.equal(completedTimeline.response.status, 200);
    assert.equal(completedTimeline.result.length, 8);
    assert.equal(completedTimeline.result.at(-1).to_status, "Completed");
    for (let index = 1; index < completedTimeline.result.length; index += 1) {
        assert.ok(
            Date.parse(completedTimeline.result[index - 1].created_at) <=
            Date.parse(completedTimeline.result[index].created_at)
        );
    }
    const completedCancellation = await request(
        `/api/matches/${secondMatch.result.matchId}/cancel`,
        { method: "POST", cookie: requester.cookie }
    );
    assert.equal(completedCancellation.response.status, 409);
    const requesterNotifications = await request("/api/notifications?unreadOnly=true", {
        cookie: requester.cookie
    });
    assert.ok(requesterNotifications.result.some(notification =>
        notification.eventType === "match_accepted"
    ));
    assert.ok(requesterNotifications.result.some(notification =>
        notification.eventType === "match_completed"
    ));
    const donorCompletedNotifications = await request("/api/notifications?unreadOnly=true", {
        cookie: donor.cookie
    });
    assert.ok(donorCompletedNotifications.result.some(notification =>
        notification.eventType === "match_completed" &&
        notification.payload.matchId === secondMatch.result.matchId
    ));
    const impact = await request("/api/impact");
    assert.ok(impact.result.completedExchanges >= 1);
});

test("donors can decline only their own pending match and keep the request open", async () => {
    const donor = await registerAndLogin("decline-donor");
    const requester = await registerAndLogin("decline-requester");
    const otherUser = await registerAndLogin("decline-other");
    const item = `Warm blanket ${crypto.randomUUID()}`;
    const locality = `North ${crypto.randomUUID()}`;

    const donation = await request("/api/donations", {
        method: "POST",
        cookie: donor.cookie,
        body: { item, category: "Clothing", quantity: "1 blanket", locality }
    });
    assert.equal(donation.response.status, 201);

    const helpRequest = await request("/api/requests", {
        method: "POST",
        cookie: requester.cookie,
        body: { item, category: "Clothing", quantity: "1 blanket", locality }
    });
    assert.equal(helpRequest.response.status, 201);

    const createMatch = () => request("/api/matches", {
        method: "POST",
        cookie: requester.cookie,
        body: {
            donationId: donation.result.donationId,
            requestId: helpRequest.result.requestId
        }
    });
    const created = await createMatch();
    assert.equal(created.response.status, 201);

    const anonymousDecline = await request(`/api/matches/${created.result.matchId}/decline`, {
        method: "POST"
    });
    assert.equal(anonymousDecline.response.status, 401);
    const requesterDecline = await request(`/api/matches/${created.result.matchId}/decline`, {
        method: "POST",
        cookie: requester.cookie
    });
    assert.equal(requesterDecline.response.status, 409);
    const unrelatedDecline = await request(`/api/matches/${created.result.matchId}/decline`, {
        method: "POST",
        cookie: otherUser.cookie
    });
    assert.equal(unrelatedDecline.response.status, 409);

    const declined = await request(`/api/matches/${created.result.matchId}/decline`, {
        method: "POST",
        cookie: donor.cookie
    });
    assert.equal(declined.response.status, 200);
    assert.equal(declined.result.status, "Declined");

    const participantMatches = await Promise.all([
        request("/api/matches", { cookie: donor.cookie }),
        request("/api/matches", { cookie: requester.cookie })
    ]);
    assert.equal(participantMatches[0].result[0].status, "Declined");
    assert.equal(participantMatches[1].result[0].status, "Declined");

    const restoredRecords = await Promise.all([
        request("/api/donations", { cookie: donor.cookie }),
        request("/api/requests", { cookie: requester.cookie })
    ]);
    assert.equal(restoredRecords[0].result[0].status, "Available");
    assert.equal(restoredRecords[1].result[0].status, "Pending");

    const requesterSuggestions = await request(
        `/api/matches/suggestions?requestId=${helpRequest.result.requestId}`,
        { cookie: requester.cookie }
    );
    assert.deepEqual(requesterSuggestions.result, []);
    const donorSuggestions = await request("/api/matches/request-suggestions", {
        cookie: donor.cookie
    });
    assert.deepEqual(donorSuggestions.result, []);

    const repeatRequest = await createMatch();
    assert.equal(repeatRequest.response.status, 409);
    const repeatDecline = await request(`/api/matches/${created.result.matchId}/decline`, {
        method: "POST",
        cookie: donor.cookie
    });
    assert.equal(repeatDecline.response.status, 409);

    const declineNotice = await request("/api/notifications?unreadOnly=true", {
        cookie: requester.cookie
    });
    assert.ok(declineNotice.result.some(notification =>
        notification.eventType === "match_declined" &&
        notification.payload.matchId === created.result.matchId
    ));
    const donorNotices = await request("/api/notifications?unreadOnly=true", {
        cookie: donor.cookie
    });
    assert.equal(donorNotices.result.some(notification =>
        notification.eventType === "match_declined"
    ), false);

    const timeline = await request(`/api/matches/${created.result.matchId}/events`, {
        cookie: requester.cookie
    });
    assert.equal(timeline.result.at(-1).to_status, "Declined");
    assert.equal(timeline.result.at(-1).note, null);

    const newHelpRequest = await request("/api/requests", {
        method: "POST",
        cookie: otherUser.cookie,
        body: { item, category: "Clothing", quantity: "1 blanket", locality }
    });
    assert.equal(newHelpRequest.response.status, 201);
    const otherUserSuggestions = await request(
        `/api/matches/suggestions?requestId=${newHelpRequest.result.requestId}`,
        { cookie: otherUser.cookie }
    );
    assert.equal(otherUserSuggestions.result.length, 1);
    assert.equal(otherUserSuggestions.result[0].donationId, donation.result.donationId);
});

test("image upload validates content, serves normalized images, and map locations are coarse aggregates", async () => {
    const owner = await registerAndLogin("image-owner");
    const firstPng = await sharp({
        create: {
            width: 40,
            height: 30,
            channels: 3,
            background: { r: 20, g: 100, b: 40 }
        }
    }).png().toBuffer();

    const invalidImage = await requestMultipart("/api/donations", {
        cookie: owner.cookie,
        formData: donationForm({
            item: "Invalid image",
            images: [{ buffer: Buffer.from("not an image"), type: "image/png" }]
        })
    });
    assert.equal(invalidImage.response.status, 400);

    const invalidMime = await requestMultipart("/api/donations", {
        cookie: owner.cookie,
        formData: donationForm({
            item: "Invalid MIME",
            images: [{ buffer: firstPng, type: "image/gif" }]
        })
    });
    assert.equal(invalidMime.response.status, 400);

    const anonymousUpload = await requestMultipart("/api/donations", {
        formData: donationForm({
            item: "Anonymous upload",
            images: [{ buffer: firstPng, type: "image/png" }]
        })
    });
    assert.equal(anonymousUpload.response.status, 401);

    const uploaded = await requestMultipart("/api/donations", {
        cookie: owner.cookie,
        formData: donationForm({
            item: "Image donation",
            images: [{ buffer: firstPng, type: "image/png" }]
        })
    });
    assert.equal(uploaded.response.status, 201);

    const imageUrl = (await request("/api/explore/donations")).result.find(listing =>
        listing.id === uploaded.result.donationId
    ).imageUrls[0];
    const publicListings = await request("/api/explore/donations");
    assert.ok(publicListings.result.some(listing => listing.id === uploaded.result.donationId));
    const imageResponse = await fetch(`${baseUrl}${imageUrl}`);
    assert.equal(imageResponse.status, 200);
    assert.match(imageResponse.headers.get("content-type"), /image\/webp/);
    assert.equal(fs.readdirSync(path.join(testDirectory, "uploads")).length, 1);

    const requester = await registerAndLogin("image-requester");
    const unrelated = await registerAndLogin("image-unrelated");
    const imageRequest = await request("/api/requests", {
        method: "POST",
        cookie: requester.cookie,
        body: {
            item: "Image donation",
            category: "Food",
            quantity: "1 kit",
            locality: "Shared test locality"
        }
    });
    assert.equal(imageRequest.response.status, 201);
    const imageMatch = await request("/api/matches", {
        method: "POST",
        cookie: requester.cookie,
        body: {
            donationId: uploaded.result.donationId,
            requestId: imageRequest.result.requestId
        }
    });
    assert.equal(imageMatch.response.status, 201);
    assert.equal((await fetch(`${baseUrl}${imageUrl}`)).status, 404);
    const ownerImage = await fetch(`${baseUrl}${imageUrl}`, {
        headers: { Cookie: owner.cookie }
    });
    const requesterImage = await fetch(`${baseUrl}${imageUrl}`, {
        headers: { Cookie: requester.cookie }
    });
    const unrelatedImage = await fetch(`${baseUrl}${imageUrl}`, {
        headers: { Cookie: unrelated.cookie }
    });
    assert.equal(ownerImage.status, 200);
    assert.equal(requesterImage.status, 200);
    assert.equal(unrelatedImage.status, 404);

    const tooManyImages = await requestMultipart("/api/donations", {
        cookie: owner.cookie,
        formData: donationForm({
            item: "Too many images",
            images: Array.from({ length: 4 }, () => ({ buffer: firstPng, type: "image/png" }))
        })
    });
    assert.equal(tooManyImages.response.status, 400);

    const oversizedImage = await requestMultipart("/api/donations", {
        cookie: owner.cookie,
        formData: donationForm({
            item: "Oversized image",
            images: [{
                buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
                type: "image/png"
            }]
        })
    });
    assert.equal(oversizedImage.response.status, 400);

    const mapDonors = await Promise.all([
        registerAndLogin("map-one"),
        registerAndLogin("map-two"),
        registerAndLogin("map-three")
    ]);
    for (const [index, user] of mapDonors.entries()) {
        const response = await request("/api/donations", {
            method: "POST",
            cookie: user.cookie,
            body: {
                item: `Map item ${index}`,
                category: "Food",
                quantity: "1",
                locality: `Map locality ${index}`,
                approxLatitude: 12.97163 + index / 10000,
                approxLongitude: 77.59461 + index / 10000
            }
        });
        assert.equal(response.response.status, 201);
    }
    const isolatedMapListing = await request("/api/donations", {
        method: "POST",
        cookie: mapDonors[0].cookie,
        body: {
            item: "Isolated map item",
            category: "Food",
            quantity: "1",
            locality: "Isolated area",
            approxLatitude: 20,
            approxLongitude: 50
        }
    });
    assert.equal(isolatedMapListing.response.status, 201);

    const locations = await request("/api/explore/locations");
    assert.equal(locations.response.status, 200);
    assert.equal(locations.result.length, 1);
    assert.equal(locations.result[0].listingCount, 3);
    assert.equal(locations.result[0].latitude, 12.97);
    assert.equal(locations.result[0].longitude, 77.59);
    assert.equal(Object.hasOwn(locations.result[0], "user_id"), false);
});

test("administration and organisation APIs enforce roles and verified writes", async () => {
    const admin = await registerAndLogin("admin");
    const member = await registerAndLogin("member");
    const organisation = await registerAndLogin("organisation", "Organisation");
    const rejectedOrganisation = await registerAndLogin("organisation-rejected", "Organisation");

    const testDatabase = new Database(databasePath);
    testDatabase.prepare("UPDATE users SET role = 'Admin' WHERE id = ?").run(admin.userId);

    const organisationSession = await request("/api/session", { cookie: organisation.cookie });
    assert.equal(organisationSession.response.status, 200);
    assert.equal(organisationSession.result.user.id, organisation.userId);
    assert.equal(organisationSession.result.user.role, "Organisation");
    const emptyProfile = await request("/api/organisation/profile", {
        cookie: organisation.cookie
    });
    assert.equal(emptyProfile.response.status, 200);
    assert.equal(emptyProfile.result, null);
    const unauthenticatedProfile = await request("/api/organisation/profile");
    assert.equal(unauthenticatedProfile.response.status, 401);
    const memberProfileRead = await request("/api/organisation/profile", {
        cookie: member.cookie
    });
    assert.equal(memberProfileRead.response.status, 403);
    const memberProfileWrite = await request("/api/organisation/profile", {
        method: "PUT",
        cookie: member.cookie,
        body: { displayName: "Unauthorised profile" }
    });
    assert.equal(memberProfileWrite.response.status, 403);

    const protectedReads = [
        "/api/admin/overview",
        "/api/admin/users",
        "/api/admin/listings",
        "/api/admin/reports",
        "/api/admin/organisations",
        "/api/admin/audit-log"
    ];
    for (const endpoint of protectedReads) {
        const forbidden = await request(endpoint, { cookie: member.cookie });
        assert.equal(forbidden.response.status, 403, `${endpoint} must reject members`);
    }
    const unauthenticated = await request("/api/admin/users");
    assert.equal(unauthenticated.response.status, 401);

    const overview = await request("/api/admin/overview", { cookie: admin.cookie });
    assert.equal(overview.response.status, 200);
    assert.ok(overview.result.users >= 4);
    const users = await request("/api/admin/users", { cookie: admin.cookie });
    assert.equal(users.response.status, 200);
    assert.ok(users.result.some(user => user.id === member.userId));
    assert.equal(Object.hasOwn(users.result[0], "password_hash"), false);

    const protectedRoleChange = await request(`/api/admin/users/${admin.userId}/role`, {
        method: "PATCH",
        cookie: admin.cookie,
        body: { role: "Individual" }
    });
    assert.equal(protectedRoleChange.response.status, 409);

    const saveProfile = await request("/api/organisation/profile", {
        method: "PUT",
        cookie: organisation.cookie,
        body: {
            displayName: "Community Organisation",
            description: "Local support",
            locality: "Central"
        }
    });
    assert.equal(saveProfile.response.status, 200);
    const editProfile = await request("/api/organisation/profile", {
        method: "PUT",
        cookie: organisation.cookie,
        body: {
            displayName: "Community Organisation",
            description: "Updated local support",
            locality: "Central North"
        }
    });
    assert.equal(editProfile.response.status, 200);
    const ownProfile = await request("/api/organisation/profile", {
        cookie: organisation.cookie
    });
    assert.equal(ownProfile.result.display_name, "Community Organisation");
    assert.equal(ownProfile.result.description, "Updated local support");
    assert.equal(ownProfile.result.locality, "Central North");
    assert.equal(ownProfile.result.verification_status, "Pending");
    const invalidProfile = await request("/api/organisation/profile", {
        method: "PUT",
        cookie: organisation.cookie,
        body: { displayName: " " }
    });
    assert.equal(invalidProfile.response.status, 400);
    const saveRejectedProfile = await request("/api/organisation/profile", {
        method: "PUT",
        cookie: rejectedOrganisation.cookie,
        body: {
            displayName: "Second Community Organisation",
            description: "Additional local support",
            locality: "North"
        }
    });
    assert.equal(saveRejectedProfile.response.status, 200);

    const pendingOrganisations = await request("/api/admin/organisations", {
        cookie: admin.cookie
    });
    assert.ok(pendingOrganisations.result.some(profile => profile.user_id === organisation.userId));
    assert.ok(pendingOrganisations.result.some(profile => profile.user_id === rejectedOrganisation.userId));
    const forbiddenVerification = await request(
        `/api/admin/organisations/${organisation.userId}/verification`,
        {
            method: "PATCH",
            cookie: member.cookie,
            body: { verificationStatus: "Verified" }
        }
    );
    assert.equal(forbiddenVerification.response.status, 403);

    const pendingWrite = await request("/api/donations", {
        method: "POST",
        cookie: organisation.cookie,
        body: {
            item: "Organisation food",
            category: "Food",
            quantity: "10 kits",
            locality: "Community center"
        }
    });
    assert.equal(pendingWrite.response.status, 403);
    const pendingRequestWrite = await request("/api/requests", {
        method: "POST",
        cookie: organisation.cookie,
        body: {
            item: "Unverified organisation request",
            category: "Food",
            quantity: "4 kits",
            locality: "Community center"
        }
    });
    assert.equal(pendingRequestWrite.response.status, 403);

    testDatabase.exec(`
        CREATE TRIGGER fail_organisation_audit
        BEFORE INSERT ON admin_audit_log
        WHEN NEW.action = 'verification'
        BEGIN SELECT RAISE(ABORT, 'audit write failed'); END;
    `);
    const failedVerification = await request(
        `/api/admin/organisations/${organisation.userId}/verification`,
        {
            method: "PATCH",
            cookie: admin.cookie,
            body: { verificationStatus: "Verified" }
        }
    );
    assert.equal(failedVerification.response.status, 500);
    assert.equal(
        testDatabase.prepare(
            "SELECT verification_status FROM organisation_profiles WHERE user_id = ?"
        ).get(organisation.userId).verification_status,
        "Pending"
    );
    testDatabase.exec("DROP TRIGGER fail_organisation_audit");

    const verifyProfile = await request(
        `/api/admin/organisations/${organisation.userId}/verification`,
        {
            method: "PATCH",
            cookie: admin.cookie,
            body: { verificationStatus: "Verified" }
        }
    );
    assert.equal(verifyProfile.response.status, 200);
    const rejectProfile = await request(
        `/api/admin/organisations/${rejectedOrganisation.userId}/verification`,
        {
            method: "PATCH",
            cookie: admin.cookie,
            body: { verificationStatus: "Rejected" }
        }
    );
    assert.equal(rejectProfile.response.status, 200);
    const publicOrganisations = await request("/api/organisations");
    assert.ok(publicOrganisations.result.some(profile =>
        profile.display_name === "Community Organisation"
    ));
    assert.equal(publicOrganisations.result.some(profile =>
        profile.display_name === "Second Community Organisation"
    ), false);
    const rejectedDonationWrite = await request("/api/donations", {
        method: "POST",
        cookie: rejectedOrganisation.cookie,
        body: {
            item: "Rejected organisation donation",
            category: "Food",
            quantity: "1 kit",
            locality: "South"
        }
    });
    assert.equal(rejectedDonationWrite.response.status, 403);
    const rejectedRequestWrite = await request("/api/requests", {
        method: "POST",
        cookie: rejectedOrganisation.cookie,
        body: {
            item: "Rejected organisation request",
            category: "Food",
            quantity: "1 kit",
            locality: "South"
        }
    });
    assert.equal(rejectedRequestWrite.response.status, 403);

    const verifiedWrite = await request("/api/donations", {
        method: "POST",
        cookie: organisation.cookie,
        body: {
            item: "Organisation food",
            category: "Food",
            quantity: "10 kits",
            locality: "Central"
        }
    });
    assert.equal(verifiedWrite.response.status, 201);
    const verifiedRequestWrite = await request("/api/requests", {
        method: "POST",
        cookie: organisation.cookie,
        body: {
            item: "Organisation help request",
            category: "Education",
            quantity: "5 books",
            locality: "Central"
        }
    });
    assert.equal(verifiedRequestWrite.response.status, 201);
    assert.equal(
        testDatabase.prepare("SELECT user_id FROM donations WHERE id = ?")
            .get(verifiedWrite.result.donationId).user_id,
        organisation.userId
    );
    assert.equal(
        testDatabase.prepare("SELECT user_id FROM requests WHERE id = ?")
            .get(verifiedRequestWrite.result.requestId).user_id,
        organisation.userId
    );

    const resubmitProfile = await request("/api/organisation/profile", {
        method: "PUT",
        cookie: organisation.cookie,
        body: {
            displayName: "Community Organisation",
            description: "Verification details updated after approval",
            locality: "Central South"
        }
    });
    assert.equal(resubmitProfile.response.status, 200);
    const profileAfterResubmission = await request("/api/organisation/profile", {
        cookie: organisation.cookie
    });
    assert.equal(profileAfterResubmission.result.verification_status, "Pending");
    const publicOrganisationsAfterEdit = await request("/api/organisations");
    assert.equal(publicOrganisationsAfterEdit.result.some(profile =>
        profile.display_name === "Community Organisation"
    ), false);
    const donationAfterResubmission = await request("/api/donations", {
        method: "POST",
        cookie: organisation.cookie,
        body: {
            item: "Pending after profile edit",
            category: "Food",
            quantity: "1 kit",
            locality: "Central"
        }
    });
    assert.equal(donationAfterResubmission.response.status, 403);
    const requestAfterResubmission = await request("/api/requests", {
        method: "POST",
        cookie: organisation.cookie,
        body: {
            item: "Pending request after profile edit",
            category: "Food",
            quantity: "1 kit",
            locality: "Central"
        }
    });
    assert.equal(requestAfterResubmission.response.status, 403);

    const memberListing = await request("/api/donations", {
        method: "POST",
        cookie: member.cookie,
        body: {
            item: "Member listing to suspend",
            category: "Food",
            quantity: "1",
            locality: "Central"
        }
    });
    assert.equal(memberListing.response.status, 201);
    const memberRequest = await request("/api/requests", {
        method: "POST",
        cookie: member.cookie,
        body: {
            item: "Member help request",
            category: "Food",
            quantity: "2 kits",
            locality: "Central"
        }
    });
    assert.equal(memberRequest.response.status, 201);

    const listings = await request("/api/admin/listings", { cookie: admin.cookie });
    assert.ok(listings.result.some(listing =>
        listing.type === "Donation" && listing.id === verifiedWrite.result.donationId
    ));
    assert.ok(listings.result.some(listing =>
        listing.type === "Request" && listing.id === memberRequest.result.requestId
    ));

    const forbiddenActiveChange = await request(`/api/admin/users/${member.userId}/active`, {
        method: "PATCH",
        cookie: member.cookie,
        body: { isActive: false }
    });
    assert.equal(forbiddenActiveChange.response.status, 403);
    const forbiddenRoleChange = await request(`/api/admin/users/${member.userId}/role`, {
        method: "PATCH",
        cookie: member.cookie,
        body: { role: "Organisation" }
    });
    assert.equal(forbiddenRoleChange.response.status, 403);

    const report = await request("/api/reports", {
        method: "POST",
        cookie: member.cookie,
        body: {
            donationId: verifiedWrite.result.donationId,
            reason: "Please review this listing."
        }
    });
    assert.equal(report.response.status, 201);
    const reports = await request("/api/admin/reports", { cookie: admin.cookie });
    assert.ok(reports.result.some(entry => entry.id === report.result.reportId));
    const forbiddenReview = await request(`/api/admin/reports/${report.result.reportId}`, {
        method: "PATCH",
        cookie: member.cookie,
        body: { status: "Actioned" }
    });
    assert.equal(forbiddenReview.response.status, 403);

    const hideListing = await request(
        `/api/admin/listings/donation/${verifiedWrite.result.donationId}/moderation`,
        {
            method: "PATCH",
            cookie: admin.cookie,
            body: { moderationStatus: "Hidden" }
        }
    );
    assert.equal(hideListing.response.status, 200);
    const forbiddenModeration = await request(
        `/api/admin/listings/donation/${memberListing.result.donationId}/moderation`,
        {
            method: "PATCH",
            cookie: member.cookie,
            body: { moderationStatus: "Hidden" }
        }
    );
    assert.equal(forbiddenModeration.response.status, 403);
    const publicListings = await request("/api/explore/donations");
    assert.equal(publicListings.result.some(listing =>
        listing.id === verifiedWrite.result.donationId
    ), false);

    testDatabase.exec(`
        CREATE TRIGGER fail_report_audit
        BEFORE INSERT ON admin_audit_log
        WHEN NEW.action = 'review'
        BEGIN SELECT RAISE(ABORT, 'audit write failed'); END;
    `);
    const failedReview = await request(`/api/admin/reports/${report.result.reportId}`, {
        method: "PATCH",
        cookie: admin.cookie,
        body: { status: "Actioned" }
    });
    assert.equal(failedReview.response.status, 500);
    assert.equal(
        testDatabase.prepare("SELECT status FROM moderation_reports WHERE id = ?")
            .get(report.result.reportId).status,
        "Open"
    );
    testDatabase.exec("DROP TRIGGER fail_report_audit");

    const reviewedReport = await request(`/api/admin/reports/${report.result.reportId}`, {
        method: "PATCH",
        cookie: admin.cookie,
        body: { status: "Actioned" }
    });
    assert.equal(reviewedReport.response.status, 200);

    const changeMemberRole = await request(`/api/admin/users/${member.userId}/role`, {
        method: "PATCH",
        cookie: admin.cookie,
        body: { role: "Organisation" }
    });
    assert.equal(changeMemberRole.response.status, 200);

    const suspendMember = await request(`/api/admin/users/${member.userId}/active`, {
        method: "PATCH",
        cookie: admin.cookie,
        body: { isActive: false }
    });
    assert.equal(suspendMember.response.status, 200);
    const suspendedSession = await request("/api/session", { cookie: member.cookie });
    assert.equal(suspendedSession.response.status, 401);
    const listingsAfterSuspension = await request("/api/explore/donations");
    assert.equal(listingsAfterSuspension.result.some(listing =>
        listing.id === memberListing.result.donationId
    ), false);

    const auditLog = await request("/api/admin/audit-log", { cookie: admin.cookie });
    const hasAuditEntry = (targetType, targetId, action) => auditLog.result.some(entry =>
        entry.targetType === targetType && entry.targetId === targetId && entry.action === action
    );
    assert.equal(hasAuditEntry("Organisation", organisation.userId, "verification"), true);
    assert.equal(hasAuditEntry("Organisation", rejectedOrganisation.userId, "verification"), true);
    assert.equal(hasAuditEntry("donation", verifiedWrite.result.donationId, "moderation"), true);
    assert.equal(hasAuditEntry("Report", report.result.reportId, "review"), true);
    assert.equal(hasAuditEntry("User", member.userId, "change_role"), true);
    assert.equal(hasAuditEntry("User", member.userId, "suspend"), true);
    const verificationAudit = testDatabase.prepare(`
        SELECT actor_user_id FROM admin_audit_log
        WHERE target_type = 'Organisation' AND target_id = ? AND action = 'verification'
    `).get(organisation.userId);
    assert.equal(verificationAudit.actor_user_id, admin.userId);
    testDatabase.close();
});
