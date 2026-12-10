/// <reference path="../pb_data/types.d.ts" />

// The Zoho mailbox is no-reply@bluebird.name (with a hyphen).
migrate((app) => {
  const settings = app.settings();
  settings.meta.senderAddress = "no-reply@bluebird.name";
  settings.smtp.username = "no-reply@bluebird.name";
  app.save(settings);
}, (app) => {
  const settings = app.settings();
  settings.meta.senderAddress = "noreply@bluebird.name";
  settings.smtp.username = "noreply@bluebird.name";
  app.save(settings);
});
