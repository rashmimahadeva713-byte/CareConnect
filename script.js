
// ---------- CARECONNECT FORM FUNCTIONALITY ----------

// Save request details
const requestForm = document.getElementById("requestForm");

function saveRequestSubmission(form) {

    form.addEventListener("submit", function(event) {

        event.preventDefault();

        const formData = new FormData(form);
        const submission = {
            type: "Request",
            name: form.querySelector("input").value.trim(),
            category: form.querySelector("select").value,
            item: form.querySelectorAll("input")[1].value.trim(),
            quantity: form.querySelectorAll("input")[2].value.trim(),
            locality: form.querySelectorAll("input")[3].value.trim(),
            date: new Date().toLocaleString()
        };

        const existingData = JSON.parse(
            localStorage.getItem("careConnectData")
        ) || [];

        existingData.push(submission);

        localStorage.setItem(
            "careConnectData",
            JSON.stringify(existingData)
        );

        alert("Your request has been submitted successfully.");

        form.reset();

        console.log("Saved submission:", submission);

    });
}

// Activate the request form
if (requestForm) {
    saveRequestSubmission(requestForm);
}
console.log("CareConnect JavaScript is ready!");

// ---------- EXPLORE PAGE SEARCH & FILTER ----------

// ---------- EXPLORE PAGE SEARCH & FILTER ----------

const searchInput = document.getElementById("searchDonation");
const categoryFilter = document.getElementById("filterCategory");
const donationCards = document.querySelectorAll(".donation-card");

if (searchInput && categoryFilter) {

    function filterDonations() {

        const searchText = searchInput.value.toLowerCase().trim();
        const selectedCategory = categoryFilter.value;

        donationCards.forEach(card => {

            const cardText = card.innerText.toLowerCase();
            const cardCategory = card.dataset.category;

            const matchesSearch = cardText.includes(searchText);

            const matchesCategory =
                selectedCategory === "All" ||
                cardCategory === selectedCategory;

            card.style.display =
                matchesSearch && matchesCategory ? "" : "none";
        });
    }

    searchInput.addEventListener("input", filterDonations);
    categoryFilter.addEventListener("change", filterDonations);
}

// ---------- LOGIN & REGISTER TAB SWITCHING ----------

const loginTab = document.getElementById("loginTab");
const registerTab = document.getElementById("registerTab");

const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");

if (loginTab && registerTab && loginForm && registerForm) {

    loginTab.addEventListener("click", function () {

        loginForm.style.display = "flex";
        registerForm.style.display = "none";

        loginTab.classList.add("active");
        registerTab.classList.remove("active");

    });

    registerTab.addEventListener("click", function () {

        loginForm.style.display = "none";
        registerForm.style.display = "flex";

        registerTab.classList.add("active");
        loginTab.classList.remove("active");

    });

}

// ---------- DASHBOARD FUNCTIONALITY ----------

const activityList = document.getElementById("activityList");

if (activityList) {

    const savedData = JSON.parse(
        localStorage.getItem("careConnectData")
    ) || [];

    const donations = savedData.filter(
        item => item.type === "Donation"
    );

    const requests = savedData.filter(
        item => item.type === "Request"
    );

    document.getElementById("donationCount").textContent =
        donations.length;

    document.getElementById("requestCount").textContent =
        requests.length;

    document.getElementById("totalCount").textContent =
        savedData.length;

    if (savedData.length > 0) {

        activityList.innerHTML = "";

        savedData.slice().reverse().forEach(item => {

            const card = document.createElement("div");
            card.className = "activity-card";

            const title = document.createElement("h3");
            title.textContent =
                item.type === "Donation"
                ? "💚 Donation Shared"
                : "🤝 Support Requested";

            const details = document.createElement("p");
            details.textContent =
                item.item + " | " + item.category +
                " | Quantity: " + item.quantity;

            const location = document.createElement("p");
            location.textContent = "📍 " + item.locality;

            const date = document.createElement("small");
            date.textContent = item.date;

            card.append(title, details, location, date);
            activityList.appendChild(card);

        });
    }
}
