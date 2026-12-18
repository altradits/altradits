// Feature switches, copied from lib/ywallet.js: env value on/true/yes/1 means on.
export const switchOn = (name) => ["on", "true", "yes", "1"].includes(String(process.env[name] || "").trim().replace(/^['"]|['"]$/g, "").toLowerCase());
