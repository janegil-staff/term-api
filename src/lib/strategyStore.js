// src/lib/strategyStore.js
import { StrategySettings } from "../models/StrategySettings.js";
import { PROBABILITIES, strategyDefaults } from "./strategyDefaults.js";

/**
 * Fills in fields added after a company's settings were first created,
 * so older documents keep working: probability frequencies and the
 * renamed "Weak" → "Poor" control quality.
 */
function backfill(settings) {
  let changed = false;
  const defaultsByKey = new Map(PROBABILITIES.map((p) => [p.key, p]));

  settings.probabilities.forEach((p, i) => {
    if (p.perYear == null) {
      const d = defaultsByKey.get(p.key) ?? PROBABILITIES[i];
      p.perYear = d?.perYear ?? 1;
      p.frequencyLabel = p.frequencyLabel || d?.frequencyLabel || "";
      changed = true;
    }
  });

  settings.controlQualities.forEach((q) => {
    if (q.key === "weak") {
      q.key = "poor";
      if (q.label === "Weak") q.label = "Poor";
      changed = true;
    }
  });
  return changed;
}

/** Loads a company's Strategy settings, creating them from the TERM defaults the first time. */
export async function loadStrategySettings(companyId) {
  const settings = await StrategySettings.findOneAndUpdate(
    { company: companyId },
    { $setOnInsert: strategyDefaults() },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );
  if (backfill(settings)) await settings.save();
  return settings;
}
