// src/lib/historyDiff.js
// Compares two descriptions of a record (see historyFields.js) and lists what changed, in words.
//
// A description is a list of parts:
//   field(key, label, raw, text)     one value; `raw` is compared, `text` is shown
//   list(key, label, items)          named things with fields of their own, matched by id
//   blocks(key, label, items)        an ordered document without stable ids (report elements)

const MAX_TEXT = 2000;
const MAX_CHANGES = 100;

export const field = (key, label, raw, text = raw) => ({ kind: "field", key, label, raw: raw ?? null, text });
export const list = (key, label, items) => ({ kind: "list", key, label, items });
export const blocks = (key, label, items) => ({ kind: "blocks", key, label, items });

const clip = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v);
  return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s;
};
const change = (label, before, after) => ({ label, before: clip(before), after: clip(after) });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isEmpty = (raw) => raw === null || raw === "" || raw === 0 || raw === false || (Array.isArray(raw) && raw.length === 0);
const quoted = (label, name) => (name ? `${label} “${name}”` : label);

/** Fields that exist on one side only are skipped: the thing they belong to was added or removed, which has its own line. */
function diffFields(before, after, prefix = "") {
  const old = new Map(before.map((f) => [f.key, f]));
  return after
    .filter((f) => old.has(f.key) && !same(old.get(f.key).raw, f.raw))
    .map((f) => change(prefix + f.label, old.get(f.key).text, f.text));
}

function diffList(before, after) {
  const old = new Map(before.items.map((i) => [i.id, i]));
  const now = new Map(after.items.map((i) => [i.id, i]));
  const out = [];
  for (const i of before.items) if (!now.has(i.id)) out.push(change(after.label, i.name, null));
  for (const i of after.items) {
    const was = old.get(i.id);
    if (!was) out.push(change(after.label, null, i.name));
    else out.push(...diffFields(was.fields, i.fields, `${quoted(after.label, was.name)} › `));
  }
  const kept = (items, other) => items.filter((i) => other.has(i.id));
  const [a, b] = [kept(before.items, now), kept(after.items, old)];
  if (!same(a.map((i) => i.id), b.map((i) => i.id))) {
    out.push(change(`${after.label} order`, a.map((i) => i.name).join(", "), b.map((i) => i.name).join(", ")));
  }
  return out;
}

const signature = (b) => JSON.stringify([b.type, b.fields.map((f) => f.raw)]);

/** Longest common subsequence of equal blocks, as [oldIndex, newIndex] pairs. */
function unchangedPairs(a, b) {
  const n = a.length;
  const m = b.length;
  const len = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  }
  const pairs = [];
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (len[i + 1][j] >= len[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

function diffBlocks(before, after) {
  const a = before.items.map((b) => ({ ...b, sig: signature(b) }));
  const b = after.items.map((x) => ({ ...x, sig: signature(x) }));
  const pairs = [...unchangedPairs(a.map((x) => x.sig), b.map((x) => x.sig)), [a.length, b.length]];

  const edited = [];
  const removed = [];
  const added = [];
  let [i, j] = [0, 0];
  // Between two unchanged blocks, blocks of the same type are the same block edited; the rest came or went
  for (const [endA, endB] of pairs) {
    const news = b.slice(j, endB);
    for (const was of a.slice(i, endA)) {
      const at = news.findIndex((x) => x.type === was.type);
      if (at < 0) removed.push(was);
      else edited.push([was, ...news.splice(at, 1)]);
    }
    added.push(...news);
    [i, j] = [endA + 1, endB + 1];
  }

  const out = edited.flatMap(([was, now]) => diffFields(was.fields, now.fields, `${was.name} › `));
  for (const was of removed) {
    const at = added.findIndex((x) => x.sig === was.sig);
    if (at < 0) out.push(change(after.label, was.name, null));
    else {
      added.splice(at, 1);
      out.push(change(`${after.label} moved`, null, was.name));
    }
  }
  return [...out, ...added.map((x) => change(after.label, null, x.name))];
}

const DIFF = {
  field: (a, b) => diffFields([a], [b]),
  list: diffList,
  blocks: diffBlocks,
};

/** What changed between two descriptions of the same record. */
export function diffParts(before, after) {
  const old = new Map(before.map((p) => [p.key, p]));
  return after.flatMap((p) => (old.has(p.key) ? DIFF[p.kind](old.get(p.key), p) : []));
}

/** The filled-in values of a new (side = "after") or deleted (side = "before") record. */
export function listParts(parts, side) {
  const line = (label, text) => (side === "after" ? change(label, null, text) : change(label, text, null));
  return parts.flatMap((p) => {
    if (p.kind === "field") return isEmpty(p.raw) ? [] : [line(p.label, p.text)];
    if (p.kind === "list") return p.items.map((i) => line(p.label, i.name));
    return p.items.length ? [line(`${p.label}s`, p.items.length)] : [];
  });
}

/** Keeps one entry to a sensible size. */
export function capChanges(changes) {
  return { changes: changes.slice(0, MAX_CHANGES), moreChanges: Math.max(0, changes.length - MAX_CHANGES) };
}
