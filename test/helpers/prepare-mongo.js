// test/helpers/prepare-mongo.js
// Runs before `npm test` (pretest): downloads MongoDB once, so the test files that start
// in parallel don't all try to download it at the same time.
import { MongoBinary } from "mongodb-memory-server";

const path = await MongoBinary.getPath();
console.log(`MongoDB for tests: ${path}`);
