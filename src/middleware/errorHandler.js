// src/middleware/errorHandler.js
import mongoose from "mongoose";
import { ZodError } from "zod";
import { HttpError } from "../lib/HttpError.js";

export function notFound(req, res) {
  res.status(404).json({ error: "Not found", code: "NOT_FOUND" });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  if (err instanceof ZodError) {
    const fields = {};
    for (const issue of err.issues) {
      const key = issue.path.join(".") || "_";
      (fields[key] ??= []).push(issue.message);
    }
    return res.status(400).json({ error: "Invalid input", code: "VALIDATION", fields });
  }
  if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern ?? {})[0] ?? "value";
    const label = { username: "login name", email: "email", name: "name" }[field] ?? field;
    return res.status(409).json({ error: `That ${label} is already in use`, code: "DUPLICATE", field });
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const first = Object.values(err.errors)[0];
    return res.status(400).json({ error: first?.message ?? "Invalid input", code: "VALIDATION" });
  }
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Request body must be valid JSON", code: "BAD_JSON" });
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error", code: "INTERNAL" });
}
