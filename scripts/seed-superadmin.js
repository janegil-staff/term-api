// scripts/seed-superadmin.js
// Creates the first superadmin, and optionally a company with a company admin.
//
//   npm run seed:superadmin -- <username> <email> "<Full name>"
//   npm run seed:superadmin -- jan jan@example.com "Jan Egil" --company "Test Company" --licenses 5
//
// Password: set SEED_PASSWORD, otherwise a strong one is generated and printed once.
// The superadmin is asked to set up 2FA at first sign-in.
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { connectDB } from "../src/config/db.js";
import { Company } from "../src/models/Company.js";
import { User } from "../src/models/User.js";

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) flags[argv[i].slice(2)] = argv[++i];
    else positional.push(argv[i]);
  }
  return { positional, flags };
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const [username, email, name] = positional;
  if (!username || !email) {
    console.error('Usage: npm run seed:superadmin -- <username> <email> "<Full name>" [--company "<Name>" --licenses 5]');
    process.exit(1);
  }

  await connectDB();

  const existing = await User.findOne({ $or: [{ username: username.toLowerCase() }, { email: email.toLowerCase() }] });
  if (existing) {
    console.error(`A user with that username or email already exists (${existing.username}, role ${existing.role}).`);
    process.exit(1);
  }

  const password = process.env.SEED_PASSWORD || randomBytes(15).toString("base64url");
  if (password.length < 10) {
    console.error("SEED_PASSWORD must be at least 10 characters.");
    process.exit(1);
  }

  const user = await User.create({
    name: name || username,
    username,
    email,
    passwordHash: await bcrypt.hash(password, 12),
    role: "superadmin",
    company: null,
  });
  console.log(`✔ Superadmin created: ${user.username} <${user.email}>`);
  if (!process.env.SEED_PASSWORD) console.log(`  Password (shown once): ${password}`);

  if (flags.company) {
    const company = await Company.findOneAndUpdate(
      { name: flags.company },
      { $setOnInsert: { name: flags.company, maxUsers: Number(flags.licenses) || 5 } },
      { upsert: true, new: true, collation: { locale: "en", strength: 2 } }
    );
    console.log(`✔ Company ready: ${company.name} (${company.maxUsers} licenses)`);
  }

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
