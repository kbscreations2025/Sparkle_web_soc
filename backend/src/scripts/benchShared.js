const fs = require("fs");
const { connectDb } = require("../db");
const Tenant = require("../models/tenant");
const { decryptSecret } = require("../secrets");

/** Connects to the database and reads the first OpenRouter key any tenant has: the bench scripts call OpenRouter directly. */
async function openrouterKey() {
  await connectDb();
  const tenant = (await Tenant.find()).find((t) => t.routableProviders().some((p) => p.provider === "openrouter"));
  if (!tenant) throw new Error("no tenant has an OpenRouter key");
  const entry = tenant.routableProviders().find((p) => p.provider === "openrouter");
  return decryptSecret((await Tenant.loadProvider(tenant._id, entry._id)).credential, { provider: "openrouter" });
}

/** A photo off the disk, as a provider takes one. */
const readPhoto = (file) => ({ mimeType: /\.png$/i.test(file) ? "image/png" : "image/jpeg", base64: fs.readFileSync(file).toString("base64") });

module.exports = { openrouterKey, readPhoto };
