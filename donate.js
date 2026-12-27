
const donateForm = document.getElementById("donateForm");
const donationMessage = document.getElementById("donationMessage");

donateForm.addEventListener("submit", async function(event) {
    event.preventDefault();

    if (donateForm.dataset.submitting === "true") {
        return;
    }

    donateForm.dataset.submitting = "true";

    const donorName = document.getElementById("donorName").value.trim();
    const donation = {
        category: document.getElementById("donationCategory").value,
        item: document.getElementById("donationItem").value.trim(),
        quantity: document.getElementById("donationQuantity").value.trim(),
        locality: document.getElementById("donorArea").value.trim()
    };

    const submitButton = donateForm.querySelector("button");

    submitButton.disabled = true;
    submitButton.textContent = "Submitting...";
    donationMessage.textContent = "Submitting your donation...";
    donationMessage.style.color = "#888";

    try {
        const response = await fetch(
            "http://localhost:3000/api/donations",
            {
                method: "POST",
                credentials: "include",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(donation)
            }
        );

        let result;
        try {
            result = await response.json();
        } catch {
            throw new Error(
                "The server returned an unreadable response. Your donation was not confirmed."
            );
        }

        if (!response.ok) {
            const message =
                result && typeof result.message === "string"
                    ? result.message
                    : "Donation submission failed.";
            throw new Error(message);
        }

        if (
            !result ||
            typeof result.message !== "string" ||
            !result.message.trim() ||
            result.donationId === undefined ||
            result.donationId === null
        ) {
            throw new Error(
                "The server did not confirm that your donation was saved."
            );
        }

        donationMessage.textContent = result.message;
        donationMessage.style.color = "green";
        donateForm.reset();

        try {
            const submissions = JSON.parse(
                localStorage.getItem("careConnectData") || "[]"
            );

            if (!Array.isArray(submissions)) {
                throw new Error("Saved activity data is not a list.");
            }

            submissions.push({
                type: "Donation",
                name: donorName,
                category: donation.category,
                item: donation.item,
                quantity: donation.quantity,
                locality: donation.locality,
                date: new Date().toLocaleString()
            });

            localStorage.setItem(
                "careConnectData",
                JSON.stringify(submissions)
            );
        } catch (error) {
            console.error(
                "Donation was saved, but dashboard activity could not be updated:",
                error
            );
        }

    } catch (error) {
        donationMessage.textContent =
            error.message || "Unable to connect to CareConnect server.";

        donationMessage.style.color = "red";

    } finally {
        delete donateForm.dataset.submitting;
        submitButton.disabled = false;
        submitButton.textContent = "Submit Donation";
    }
});
