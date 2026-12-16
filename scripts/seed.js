// scripts/seed.js
// Sample data across the whole app, in its own company marked as sample.
// Real companies and their data are never changed.
//
//   npm run seed                 create the sample company (if it isn't there)
//   npm run seed:reset           remove it and create it again with fresh dates
//   npm run seed:remove          remove the sample company, its data and its users
//   npm run seed -- --company "Demo AS"    use another company name
//
// Superadmins can do the same from Admin → Companies → Sample data in the web app.
//
// Users get SEED_PASSWORD, or a generated password that is printed once.
// sample.admin is an admin, so it's asked to set up 2FA at first sign-in.
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { connectDB } from "../src/config/db.js";
import { removeSampleCompanies, seedSampleCompany } from "../src/lib/sampleCompany.js";

function parseArgs(argv) {
  const [command = "seed", ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i++) if (rest[i].startsWith("--")) flags[rest[i].slice(2)] = rest[++i];
  return { command, flags };
}

async function seed(flags) {
  const password = process.env.SEED_PASSWORD || randomBytes(12).toString("base64url");
  if (password.length < 10) throw new Error("SEED_PASSWORD must be at least 10 characters.");

  const { company, users } = await seedSampleCompany({ name: flags.company, password });
  console.log(`\nSample company ready: ${company.name}`);
  console.log("Sign in with these emails:");
  for (const u of users) console.log(`  ${u.email.padEnd(26)} ${u.role.padEnd(9)} ${u.name}`);
  console.log(process.env.SEED_PASSWORD ? "Password: SEED_PASSWORD" : `Password (shown once): ${password}`);
  console.log("Superadmins can also pick the company in the company menu on each page.");
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (!["seed", "reset", "remove"].includes(command)) {
    console.error("Usage: node scripts/seed.js [seed|reset|remove] [--company \"Name\"]");
    process.exit(1);
  }

  await connectDB();
  console.log(`Database: ${mongoose.connection.name} on ${mongoose.connection.host}\n`);

  if (command === "remove" || command === "reset") await removeSampleCompanies();
  if (command === "seed" || command === "reset") await seed(flags);

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(`✖ ${err.message}`);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
