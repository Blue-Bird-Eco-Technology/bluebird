// Single access point to the PocketBase backend (https://auto.bluebird.name/api/).
// Pages and auth.js talk to the backend only through this module.

import PocketBase from "./vendor/pocketbase.es.mjs";

// Same origin as the site (auto.bluebird.name, or a local "pocketbase serve --publicDir=.").
export const pb = new PocketBase("/");
// Several components may load the same lists in parallel; don't let the SDK cancel them.
pb.autoCancellation(false);

/** Normalized user shape used by the UI. */
export function toUser(record) {
    if (!record) return null;
    return {
        id: record.id,
        name: record.name || "",
        email: record.email || "",
        photoURL: record.avatar ? pb.files.getURL(record, record.avatar, { thumb: "100x100" }) : "",
    };
}

export function currentUser() {
    return pb.authStore.isValid ? toUser(pb.authStore.record) : null;
}

/** Calls cb(user|null) now and on every auth change. Returns an unsubscribe function. */
export function onAuthChange(cb) {
    return pb.authStore.onChange(() => cb(currentUser()), true);
}

/** Re-validates the stored token with the server (drops it if the user was deleted or the token expired). */
export async function refreshSession() {
    if (!pb.authStore.isValid) {
        pb.authStore.clear();
        return null;
    }
    try {
        await pb.collection("users").authRefresh();
    } catch (_) {
        pb.authStore.clear();
    }
    return currentUser();
}

export async function signIn(email, password) {
    await pb.collection("users").authWithPassword(email.trim(), password);
}

export async function signUp(name, email, password) {
    await pb.collection("users").create({
        name: name.trim(),
        email: email.trim(),
        password,
        passwordConfirm: password,
    });
    await signIn(email, password);
    // Fire-and-forget: works once SMTP is configured, harmless otherwise.
    pb.collection("users").requestVerification(email.trim()).catch(() => {});
}

export async function requestPasswordReset(email) {
    await pb.collection("users").requestPasswordReset(email.trim());
}

/** True when the Google OAuth2 provider is enabled on the server. */
export async function isGoogleEnabled() {
    try {
        const methods = await pb.collection("users").listAuthMethods();
        return Boolean(methods?.oauth2?.enabled && methods.oauth2.providers?.some((p) => p.name === "google"));
    } catch (_) {
        return false;
    }
}

export function signInWithGoogle() {
    // No async/await before the popup opens: Safari blocks popups opened after an await.
    return pb.collection("users").authWithOAuth2({ provider: "google" });
}

export function signOut() {
    pb.authStore.clear();
}

/** Maps a PocketBase error to a short, user-facing message. */
export function describeError(error, lang = "en") {
    const ar = lang === "ar";
    const status = error?.status;
    const data = error?.response?.data || {};
    if (data.email?.code === "validation_not_unique") {
        return ar ? "هذا البريد الإلكتروني مسجل بالفعل." : "This email is already registered.";
    }
    if (data.password) {
        return ar ? "كلمة المرور قصيرة جدًا (8 أحرف على الأقل)." : "Password is too short (at least 8 characters).";
    }
    if (data.email) {
        return ar ? "البريد الإلكتروني غير صالح." : "Please enter a valid email.";
    }
    if (status === 400 && !Object.keys(data).length) {
        return ar ? "البريد الإلكتروني أو كلمة المرور غير صحيحة." : "Incorrect email or password.";
    }
    if (status === 429) {
        return ar ? "محاولات كثيرة جدًا. حاول مرة أخرى بعد دقيقة." : "Too many attempts. Please try again in a minute.";
    }
    if (status === 0) {
        return ar ? "لا يوجد اتصال بالخادم." : "Cannot reach the server. Check your connection.";
    }
    return ar ? "حدث خطأ. حاول مرة أخرى." : "Something went wrong. Please try again.";
}

// ---------------- favorites ----------------

/**
 * Loads the current user's favorites and keeps them in sync in real time.
 * cb receives a Map<carId, favorite>. Returns an unsubscribe function.
 */
export async function subscribeFavorites(cb) {
    const user = currentUser();
    const map = new Map();
    if (!user) {
        cb(map);
        return () => {};
    }

    const fromRecord = (r) => ({
        recordId: r.id,
        id: r.car_id,
        title: r.title,
        image: r.image,
        year: r.year,
        price: r.price,
    });

    let unsubscribe = () => {};
    try {
        unsubscribe = await pb.collection("favorites").subscribe("*", (e) => {
            if (e.action === "delete") {
                map.delete(e.record.car_id);
            } else {
                map.set(e.record.car_id, fromRecord(e.record));
            }
            cb(new Map(map));
        });
    } catch (err) {
        console.error("Realtime favorites unavailable:", err);
    }

    const records = await pb.collection("favorites").getFullList({ sort: "-created" });
    records.forEach((r) => map.set(r.car_id, fromRecord(r)));
    cb(new Map(map));

    return () => {
        unsubscribe().catch?.(() => {});
    };
}

export async function addFavorite(car) {
    const user = currentUser();
    if (!user) throw new Error("not signed in");
    return pb.collection("favorites").create({
        user: user.id,
        car_id: String(car.id),
        title: car.title || "",
        image: car.image || "",
        year: String(car.year || ""),
        price: String(car.price || ""),
    });
}

export async function removeFavorite(recordId) {
    return pb.collection("favorites").delete(recordId);
}

// ---------------- reviews ----------------

/** Reviews for one car, newest first, with author name/avatar. */
export async function listReviews(carId) {
    const records = await pb.collection("reviews").getFullList({
        filter: pb.filter("car_id = {:carId}", { carId: String(carId) }),
        sort: "-created",
        expand: "user",
        fields: "id,rating,text,created,expand.user.id,expand.user.name,expand.user.avatar,expand.user.collectionId",
    });
    return records.map((r) => {
        const author = r.expand?.user;
        return {
            id: r.id,
            rating: r.rating,
            text: r.text,
            createdAt: r.created,
            userName: author?.name || "",
            userPhoto: author?.avatar ? pb.files.getURL(author, author.avatar, { thumb: "100x100" }) : "",
        };
    });
}

export async function addReview(carId, rating, text) {
    const user = currentUser();
    if (!user) throw new Error("not signed in");
    return pb.collection("reviews").create({
        user: user.id,
        car_id: String(carId),
        rating: Number(rating),
        text: String(text).trim(),
    });
}

/** Average rating and count for many cars in one request. Returns Map<carId, {avg, count}>. */
export async function getRatings(carIds) {
    const ids = [...new Set(carIds.map(String))].filter(Boolean);
    const result = new Map();
    if (!ids.length) return result;

    // Keep each filter short enough for a URL.
    for (let i = 0; i < ids.length; i += 50) {
        const chunk = ids.slice(i, i + 50);
        const params = {};
        const expr = chunk.map((id, n) => {
            params[`id${n}`] = id;
            return `id = {:id${n}}`;
        }).join(" || ");
        const records = await pb.collection("car_ratings").getFullList({
            filter: pb.filter(expr, params),
        });
        records.forEach((r) => result.set(String(r.id), { avg: Number(r.avg) || 0, count: Number(r.count) || 0 }));
    }
    return result;
}
