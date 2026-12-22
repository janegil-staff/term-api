// test/unit/historyDiff.test.js
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { blocks, capChanges, diffParts, field, list, listParts } from "../../src/lib/historyDiff.js";

const item = (id, name, status = "open") => ({ id, name, fields: [field("name", "Name", name), field("status", "Status", status)] });
const block = (type, title, text = "") => ({ type, name: `${type} ${title}`.trim(), fields: [field("title", "Title", title), field("text", "Text", text)] });

describe("fields", () => {
  test("compares the raw value but shows the text", () => {
    const before = [field("p", "Probability", "remote", "Remote"), field("n", "Loss", 1000, "NOK 1,000")];
    const after = [field("p", "Probability", "seldom", "Seldom"), field("n", "Loss", 1000, "EUR 1,000")];
    assert.deepEqual(diffParts(before, after), [{ label: "Probability", before: "Remote", after: "Seldom" }]);
  });

  test("an emptied field has no value after", () => {
    assert.deepEqual(diffParts([field("d", "Description", "Fire")], [field("d", "Description", "")]), [{ label: "Description", before: "Fire", after: null }]);
  });

  test("very long texts are shortened", () => {
    const [c] = diffParts([field("d", "D", "")], [field("d", "D", "x".repeat(5000))]);
    assert.equal(c.after.length, 2001);
  });
});

describe("lists", () => {
  test("added, removed and edited items", () => {
    const before = [list("r", "Recommendation", [item(1, "Sprinklers"), item(2, "Guards")])];
    const after = [list("r", "Recommendation", [item(1, "Sprinklers", "done"), item(3, "Alarm")])];
    assert.deepEqual(diffParts(before, after), [
      { label: "Recommendation", before: "Guards", after: null },
      { label: "Recommendation “Sprinklers” › Status", before: "open", after: "done" },
      { label: "Recommendation", before: null, after: "Alarm" },
    ]);
  });

  test("a new order", () => {
    const [a, b] = [item(1, "A"), item(2, "B")];
    assert.deepEqual(diffParts([list("r", "Severity", [a, b])], [list("r", "Severity", [b, a])]), [{ label: "Severity order", before: "A, B", after: "B, A" }]);
  });
});

describe("blocks (report elements)", () => {
  const doc = [block("chapter", "One"), block("text", "", "First"), block("chapter", "Two"), block("text", "", "Second")];

  test("no changes", () => assert.deepEqual(diffParts([blocks("b", "Element", doc)], [blocks("b", "Element", structuredClone(doc))]), []));

  test("an edit is found even when blocks were added before it", () => {
    const after = [block("chart", ""), doc[0], block("text", "", "First, changed"), doc[2], doc[3]];
    assert.deepEqual(diffParts([blocks("b", "Element", doc)], [blocks("b", "Element", after)]), [
      { label: "text › Text", before: "First", after: "First, changed" },
      { label: "Element", before: null, after: "chart" },
    ]);
  });

  test("removed and moved blocks", () => {
    assert.deepEqual(diffParts([blocks("b", "Element", doc)], [blocks("b", "Element", doc.slice(0, 3))]), [{ label: "Element", before: "text", after: null }]);
    const chart = block("chart", "Losses");
    const moved = diffParts([blocks("b", "Element", [chart, ...doc])], [blocks("b", "Element", [...doc, chart])]);
    assert.deepEqual(moved, [{ label: "Element moved", before: null, after: "chart Losses" }]);
  });
});

test("new and deleted records list only what was filled in", () => {
  const parts = [field("d", "Description", "Fire"), field("c", "Causes", ""), field("l", "Loss", 0, "NOK 0"), list("r", "Recommendation", [item(1, "Alarm")])];
  assert.deepEqual(listParts(parts, "after"), [
    { label: "Description", before: null, after: "Fire" },
    { label: "Recommendation", before: null, after: "Alarm" },
  ]);
  assert.equal(listParts(parts, "before")[0].before, "Fire");
});

test("an entry keeps at most 100 changes and counts the rest", () => {
  const { changes, moreChanges } = capChanges(Array.from({ length: 130 }, (_, i) => ({ label: String(i) })));
  assert.deepEqual([changes.length, moreChanges], [100, 30]);
});
