// src/lib/sequence.js
import { HttpError } from "./HttpError.js";

/**
 * Creates a document with the next running number (`ref`) for its company.
 * Retries if two people save at the same moment (needs a unique { company, ref } index).
 */
export async function createNumbered(Model, fields) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const last = await Model.findOne({ company: fields.company }).sort({ ref: -1 }).select("ref");
    try {
      return await Model.create({ ...fields, ref: (last?.ref ?? 0) + 1 });
    } catch (err) {
      if (err?.code !== 11000) throw err;
    }
  }
  throw new HttpError(409, "Couldn't number the record. Please try again.", "CONFLICT");
}
