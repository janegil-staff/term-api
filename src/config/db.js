// src/config/db.js
import mongoose from "mongoose";

let connecting = null;

export async function connectDB(uri = process.env.MONGODB_URI) {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  if (!uri) throw new Error("MONGODB_URI is not set");
  connecting ??= mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 }).catch((err) => {
    connecting = null;
    throw err;
  });
  await connecting;
  return mongoose.connection;
}

export async function disconnectDB() {
  await mongoose.disconnect();
  connecting = null;
}
