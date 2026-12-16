import {
    onAuthChange,
    refreshSession,
    subscribeFavorites,
    addFavorite,
    removeFavorite,
    signIn,
    signUp,
    signInWithGoogle,
    isGoogleEnabled,
    signOut,
    describeError
} from "./backend.js?v=5";

let currentUser = null;
let unsubscribeFavorites = null;
let favoritesGeneration = 0;
const userFavoritesMap = new Map();

const profileAvatar = document.getElementById("profileAvatar");
const profileAvatarFallback = document.getElementById("profileAvatarFallback");
const profileName = document.getElementById("profileName");
const profileEmail = document.getElementById("profileEmail");
const profileSignOut = document.getElementById("profileSignOut");
const profileFavorites = document.getElementById("profileFavorites");
const profileFavoritesStatus = document.getElementById("profileFavoritesStatus");
const accountContent = document.getElementById("accountContent");
const accountGuest = document.getElementById("accountGuest");

const authForm = document.getElementById("authForm");
const authEmail = document.getElementById("authEmail");
const authPassword = document.getElementById("authPassword");
const authError = document.getElementById("authError");
const googleBtn = document.getElementById("googleBtn");

function currentLang() {
    return document.documentElement.lang || "en";
}

async function handleAuthState(user) {
    currentUser = user;
    updateAccountUI(user);
    const accountLoading = document.getElementById("accountLoading");
    if (accountLoading) accountLoading.hidden = true;
    if (accountContent) accountContent.hidden = !user;
    if (accountGuest) accountGuest.hidden = Boolean(user);

    if (unsubscribeFavorites) {
        unsubscribeFavorites();
        unsubscribeFavorites = null;
    }

    const generation = ++favoritesGeneration;
    userFavoritesMap.clear();
    updateFavoriteButtonsUI();
    renderProfileFavorites();

    if (user) {
        try {
            const unsubscribe = await subscribeFavorites((map) => {
                if (generation !== favoritesGeneration) return;
                userFavoritesMap.clear();
                map.forEach((value, key) => userFavoritesMap.set(key, value));
                updateFavoriteButtonsUI();
                renderProfileFavorites();
            });
            if (generation === favoritesGeneration) {
                unsubscribeFavorites = unsubscribe;
            } else {
                unsubscribe();
            }
        } catch (error) {
            console.error("Error loading favorites:", error);
        }
    }

    document.dispatchEvent(new CustomEvent("auth-state-changed", { detail: { user } }));
}

// Validate the stored session once, then follow every auth change.
let lastUserId;
refreshSession().finally(() => {
    onAuthChange((user) => {
        const id = user ? user.id : null;
        if (id === lastUserId) {
            currentUser = user;
            updateAccountUI(user);
            return;
        }
        lastUserId = id;
        handleAuthState(user);
    });
});

document.addEventListener("change", (event) => {
    if (event.target.id === "languageSelect") {
        updateAccountUI(currentUser);
    }
});

async function handleFavoriteToggle(button) {
    if (!currentUser) {
        window.location.href = "login.html";
        return;
    }

    const carId = button.dataset.carId;
    if (!carId) return;

    const existing = userFavoritesMap.get(String(carId));
    if (button.dataset.busy) return;
    button.dataset.busy = "1";

    try {
        if (existing) {
            await removeFavorite(existing.recordId);
            userFavoritesMap.delete(String(carId));
        } else {
            const record = await addFavorite({
                id: carId,
                title: button.dataset.title,
                image: button.dataset.image,
                year: button.dataset.year,
                price: button.dataset.price
            });
            userFavoritesMap.set(String(carId), {
                recordId: record.id,
                id: record.car_id,
                title: record.title,
                image: record.image,
                year: record.year,
                price: record.price
            });
        }
        updateFavoriteButtonsUI();
        renderProfileFavorites();
    } catch (error) {
        console.error("Failed to update favorites:", error);
    } finally {
        delete button.dataset.busy;
    }
}

document.addEventListener("click", (event) => {
    const favButton = event.target.closest("[data-favorite-button]");
    if (favButton) {
        handleFavoriteToggle(favButton);
    }
});

document.addEventListener("bluebird-favorites-refresh", () => {
    updateFavoriteButtonsUI();
});

function updateFavoriteButtonsUI() {
    const favButtons = document.querySelectorAll("[data-favorite-button]");
    favButtons.forEach((btn) => {
        const carId = btn.dataset.carId;
        const isFav = carId && userFavoritesMap.has(String(carId));

        btn.setAttribute("aria-pressed", isFav ? "true" : "false");
        btn.classList.toggle("is-active", Boolean(isFav));
        btn.classList.toggle("is-favorite", Boolean(isFav));
        const language = document.documentElement.lang || "en";
        const label = isFav
            ? (language === "ar" ? "إزالة من المفضلة" : "Remove from favorites")
            : (language === "ar" ? "إضافة إلى المفضلة" : "Add to favorites");
        btn.setAttribute("aria-label", label);
        btn.title = label;
        btn.innerHTML = `
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="m12 3.2 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>
            </svg>`;
        const icon = document.documentElement.dataset.theme === "dark" ? "#121820" : "#ffffff";
        btn.style.setProperty("--favorite-icon", icon);
        const starSvg = btn.querySelector("svg");
        if (starSvg) {
            starSvg.style.stroke = icon;
            starSvg.style.fill = isFav ? icon : "none";
            const starPath = starSvg.querySelector("path");
            if (starPath) starPath.style.fill = isFav ? icon : "none";
        }
    });
}

const favoriteThemeObserver = new MutationObserver(() => {
    updateFavoriteButtonsUI();
});

favoriteThemeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"]
});

function renderProfileFavorites() {
    if (!profileFavorites) return;

    profileFavorites.replaceChildren();

    if (!currentUser) {
        if (profileFavoritesStatus) profileFavoritesStatus.textContent = "";
        return;
    }

    if (userFavoritesMap.size === 0) {
        if (profileFavoritesStatus) {
            const lang = document.documentElement.lang || "en";
            profileFavoritesStatus.textContent = lang === "ar" ? "لا توجد سيارات مفضلة" : "No favorites added yet.";
        }
        return;
    }

    if (profileFavoritesStatus) profileFavoritesStatus.textContent = "";

    userFavoritesMap.forEach((car) => {
        const item = document.createElement("div");
        item.className = "profile-favorite-item";

        const img = document.createElement("img");
        img.src = car.image || "assets/images/logo.png";
        img.alt = car.title || "Car";

        const info = document.createElement("div");
        info.className = "profile-favorite-info";

        const title = document.createElement("a");
        title.href = `car-details.html?id=${encodeURIComponent(car.id)}`;
        title.textContent = car.title || `Car #${car.id}`;

        const details = document.createElement("p");
        details.textContent = [car.year, car.price ? `${car.price} KRW` : ""].filter(Boolean).join(" · ");

        info.append(title, details);

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "favorite-remove-btn";
        removeBtn.dataset.favoriteButton = "";
        removeBtn.dataset.carId = car.id;
        removeBtn.innerHTML = `
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="m12 3.2 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>
            </svg>`;
        const lang = document.documentElement.lang || "en";
        const removeLabel = lang === "ar" ? "إزالة من المفضلة" : "Remove from favorites";
        removeBtn.setAttribute("aria-label", removeLabel);
        removeBtn.title = removeLabel;
        const removeIcon = document.documentElement.dataset.theme === "dark" ? "#121820" : "#ffffff";
        removeBtn.style.setProperty("--favorite-icon", removeIcon);
        const removeSvg = removeBtn.querySelector("svg");
        if (removeSvg) {
            removeSvg.style.fill = removeIcon;
            removeSvg.style.stroke = removeIcon;
        }

        item.append(img, info, removeBtn);
        profileFavorites.append(item);
    });

    updateFavoriteButtonsUI();
}

function updateAccountUI(user) {
    const accountButtons = document.querySelectorAll("[data-account-button]");

    accountButtons.forEach((btn) => {
        const nameSpan = btn.querySelector(".account-name");
        const avatarImg = btn.querySelector(".account-avatar");
        const fallbackSpan = btn.querySelector(".account-avatar-fallback");
        const accountIcon = btn.querySelector(".mobile-account-icon");
        const isHeaderAccountButton = btn.classList.contains("account-button");
        if (accountIcon) accountIcon.classList.toggle("is-hidden", Boolean(user));
        if (isHeaderAccountButton) {
            btn.classList.toggle("is-authenticated", Boolean(user));
            if (user) {
                const displayName = user.name || user.email?.split("@")[0] || "Account";
                btn.setAttribute("aria-label", `Account: ${displayName}`);
                btn.title = displayName;
            } else {
                btn.removeAttribute("aria-label");
                btn.removeAttribute("title");
            }
        }

        if (user) {
            const displayName = user.name || user.email?.split("@")[0] || "Account";
            if (nameSpan && !btn.classList.contains("mobile-account-button")) nameSpan.textContent = displayName;

            if (user.photoURL) {
                if (avatarImg) {
                    avatarImg.src = user.photoURL;
                    avatarImg.hidden = false;
                }
                if (fallbackSpan) fallbackSpan.hidden = true;
            } else {
                if (avatarImg) avatarImg.hidden = true;
                if (fallbackSpan) {
                    fallbackSpan.textContent = displayName.charAt(0).toUpperCase();
                    fallbackSpan.hidden = false;
                }
            }
        } else {
            const lang = document.documentElement.lang || "en";
            if (nameSpan) {
                nameSpan.textContent = btn.classList.contains("mobile-account-button")
                    ? (lang === "ar" ? "الحساب" : "Account")
                    : (lang === "ar" ? "تسجيل الدخول" : "Sign in");
            }
            if (avatarImg) avatarImg.hidden = true;
            if (fallbackSpan) fallbackSpan.hidden = true;
        }
    });

    if (user && profileName && profileEmail) {
        profileName.textContent = user.name || user.email?.split("@")[0] || "Account";
        profileEmail.textContent = user.email || "";

        if (user.photoURL && profileAvatar) {
            profileAvatar.src = user.photoURL;
            profileAvatar.hidden = false;
            if (profileAvatarFallback) profileAvatarFallback.hidden = true;
        } else if (profileAvatarFallback) {
            profileAvatarFallback.textContent = (user.name || user.email || "A").charAt(0).toUpperCase();
            profileAvatarFallback.hidden = false;
            if (profileAvatar) profileAvatar.hidden = true;
        }
    }
}

document.querySelectorAll("[data-account-button]").forEach((btn) => {
    btn.addEventListener("click", () => {
        window.location.href = "account.html";
    });
});

if (profileSignOut) {
    profileSignOut.addEventListener("click", async () => {
        signOut();
        window.location.reload();
    });
}

if (authForm) {
    authForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        showAuthError("");

        const nameFieldGroup = document.getElementById("nameFieldGroup");
        const isRegister = nameFieldGroup && !nameFieldGroup.hidden;

        try {
            if (isRegister) {
                const nameInput = document.getElementById("authName");
                await signUp(nameInput ? nameInput.value : "", authEmail.value, authPassword.value);
            } else {
                await signIn(authEmail.value, authPassword.value);
            }
            window.location.href = "index.html";
        } catch (error) {
            showAuthError(describeError(error, currentLang()));
        }
    });
}

if (googleBtn) {
    // Shown only when the Google provider is enabled in PocketBase.
    googleBtn.hidden = true;
    isGoogleEnabled().then((enabled) => {
        googleBtn.hidden = !enabled;
    });
    googleBtn.addEventListener("click", () => {
        showAuthError("");
        signInWithGoogle()
            .then(() => {
                window.location.href = "index.html";
            })
            .catch((error) => {
                if (error?.isAbort) return;
                showAuthError(describeError(error, currentLang()));
            });
    });
}

function showAuthError(msg) {
    if (!authError) return;
    if (msg) {
        authError.textContent = msg;
        authError.hidden = false;
    } else {
        authError.textContent = "";
        authError.hidden = true;
    }
}
