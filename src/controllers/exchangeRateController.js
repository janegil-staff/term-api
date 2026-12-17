// src/controllers/exchangeRateController.js
// Currency list and live exchange rates for the "Change currency" dialog.
// Source: Frankfurter (frankfurter.dev) — free, open source, no API key. Reference rates
// from the ECB and other central banks, published once or a few times a day.
import { z } from "zod";
import { HttpError } from "../lib/HttpError.js";

const BASE_URL = (process.env.FRANKFURTER_URL || "https://api.frankfurter.dev/v2").replace(/\/$/, "");
const CURRENCIES_TTL = 24 * 60 * 60 * 1000; // the list barely changes
const RATE_TTL = 60 * 60 * 1000; // reference rates update a few times a day at most

let currencyCache = { at: 0, data: null };
const rateCache = new Map(); // "NOK:EUR" -> { at, data }

async function frankfurter(path) {
  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new HttpError(502, "Couldn't reach the exchange rate service — enter the rate manually", "UPSTREAM");
  }
  if (res.status === 404 || res.status === 422) return null;
  if (!res.ok) throw new HttpError(502, "The exchange rate service failed — enter the rate manually", "UPSTREAM");
  return res.json();
}

// GET /api/company/currencies — [{ code, name, symbol }] for currencies in use today
export async function listCurrencies(req, res) {
  if (!currencyCache.data || Date.now() - currencyCache.at > CURRENCIES_TTL) {
    const list = await frankfurter("/currencies");
    if (!Array.isArray(list)) throw new HttpError(502, "Couldn't load the currency list", "UPSTREAM");
    currencyCache = {
      at: Date.now(),
      data: list
        .filter((c) => c.type === "currency" && !c.end_date && /^[A-Z]{3}$/.test(c.iso_code))
        .map((c) => ({ code: c.iso_code, name: c.name, symbol: c.symbol ?? null }))
        .sort((a, b) => a.code.localeCompare(b.code)),
    };
  }
  res.set("Cache-Control", "private, max-age=3600");
  res.json({ currencies: currencyCache.data });
}

const code = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code"));
const rateQuery = z.object({ from: code, to: code });

// GET /api/company/exchange-rate?from=NOK&to=EUR — { from, to, rate, date, source }
export async function getExchangeRate(req, res) {
  const { from, to } = rateQuery.parse(req.query ?? {});
  if (from === to) return res.json({ from, to, rate: 1, date: null, source: null });

  const key = `${from}:${to}`;
  const hit = rateCache.get(key);
  if (hit && Date.now() - hit.at < RATE_TTL) return res.json(hit.data);

  const r = await frankfurter(`/rate/${from}/${to}`);
  if (!r || !(Number(r.rate) > 0)) {
    throw new HttpError(404, `No exchange rate available for ${from} → ${to} — enter it manually`, "NO_RATE");
  }
  const data = { from, to, rate: Number(r.rate), date: r.date ?? null, source: "Frankfurter" };
  rateCache.set(key, { at: Date.now(), data });
  res.json(data);
}
