/// <reference path="../pb_data/types.d.ts" />

// Initial schema for auto.bluebird.name: favorites, reviews, car_ratings (view)
// and app settings. Replaces Firebase Auth + Firestore (see firestore.rules history).

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");

  // users: anyone may view a single profile (needed to show review authors via expand).
  // Email stays hidden unless the owner sets emailVisibility. Listing stays owner-only
  // so nobody can enumerate accounts.
  users.listRule = "id = @request.auth.id";
  users.viewRule = "";
  app.save(users);

  // ---------- favorites ----------
  const favorites = new Collection({
    type: "base",
    name: "favorites",
    listRule: "@request.auth.id != \"\" && user = @request.auth.id",
    viewRule: "@request.auth.id != \"\" && user = @request.auth.id",
    createRule: "@request.auth.id != \"\" && @request.body.user = @request.auth.id",
    updateRule: null,
    deleteRule: "@request.auth.id != \"\" && user = @request.auth.id",
    fields: [
      { name: "user", type: "relation", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: true },
      { name: "car_id", type: "text", required: true, max: 32, pattern: "^[0-9A-Za-z_-]+$" },
      { name: "title", type: "text", max: 300 },
      { name: "image", type: "text", max: 1000 },
      { name: "year", type: "text", max: 16 },
      { name: "price", type: "text", max: 32 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_favorites_user_car ON favorites (user, car_id)",
    ],
  });
  app.save(favorites);

  // ---------- reviews ----------
  const reviews = new Collection({
    type: "base",
    name: "reviews",
    listRule: "",
    viewRule: "",
    createRule: "@request.auth.id != \"\" && @request.body.user = @request.auth.id",
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "user", type: "relation", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: true },
      { name: "car_id", type: "text", required: true, max: 32, pattern: "^[0-9A-Za-z_-]+$" },
      { name: "rating", type: "number", required: true, min: 1, max: 5, onlyInt: true },
      { name: "text", type: "text", required: true, min: 1, max: 2000 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_reviews_car ON reviews (car_id, created)",
    ],
  });
  app.save(reviews);

  // ---------- car_ratings (read-only aggregate) ----------
  const carRatings = new Collection({
    type: "view",
    name: "car_ratings",
    listRule: "",
    viewRule: "",
    viewQuery: "SELECT car_id AS id, COUNT(*) AS count, ROUND(AVG(rating), 1) AS avg FROM reviews GROUP BY car_id",
  });
  app.save(carRatings);

  // ---------- settings (no secrets here: SMTP password is entered in the admin UI) ----------
  const settings = app.settings();
  settings.meta.appName = "Blue Bird Auto";
  settings.meta.appURL = "https://auto.bluebird.name";
  settings.meta.senderName = "Blue Bird";
  settings.meta.senderAddress = "noreply@bluebird.name";
  settings.meta.hideControls = true;

  settings.smtp.host = "smtp.zoho.com";
  settings.smtp.port = 587;
  settings.smtp.username = "noreply@bluebird.name";
  settings.smtp.tls = false; // STARTTLS on 587 (implicit TLS is port 465, blocked by Hetzner)

  // Behind Caddy on the same host: take the client IP from X-Forwarded-For.
  settings.trustedProxy.headers = ["X-Forwarded-For"];
  settings.trustedProxy.useLeftmostIP = false;

  settings.rateLimits.enabled = true;
  settings.rateLimits.rules = [
    { label: "*:auth", audience: "", duration: 60, maxRequests: 10 },
    { label: "users:create", audience: "", duration: 3600, maxRequests: 5 },
    { label: "reviews:create", audience: "", duration: 60, maxRequests: 5 },
    { label: "*:create", audience: "", duration: 10, maxRequests: 20 },
    { label: "/api/", audience: "", duration: 10, maxRequests: 300 },
  ];

  settings.backups.cron = "30 3 * * *";
  settings.backups.cronMaxKeep = 7;

  settings.logs.maxDays = 14;

  app.save(settings);
}, (app) => {
  for (const name of ["car_ratings", "reviews", "favorites"]) {
    try { app.delete(app.findCollectionByNameOrId(name)); } catch (_) {}
  }
});
