// The search page's script as built (dist/), run in Node against a small stand-in
// for the four elements it touches, with the index fetch under the test's control.
// Run after `npm run build`: npm test.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const dist = new URL("../dist/", import.meta.url);
const page = readFileSync(new URL("search.html", dist), "utf8");
const src = page.match(
  /<script type="module" src="\/(_astro\/search\.[^"]+\.js)"/,
)?.[1];
assert.ok(src, "dist/search.html loads no search script");
const index = JSON.parse(readFileSync(new URL("search-index.json", dist), "utf8"));

const TERM = "streak";
const hits = index.filter((e) =>
  `${e.title} ${e.description} ${e.tags.join(" ")} ${e.category}`
    .toLowerCase()
    .includes(TERM),
).length;
assert.ok(hits > 1, `no post mentions "${TERM}"`);

function element() {
  const classes = new Set();
  const listeners = [];
  return {
    textContent: "",
    value: "",
    className: "",
    href: "",
    children: [],
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, on = !classes.has(c)) => (on ? classes.add(c) : classes.delete(c)),
      contains: (c) => classes.has(c),
    },
    addEventListener: (_type, fn) => listeners.push(fn),
    type(text) {
      this.value = text;
      for (const fn of listeners) fn({ type: "input" });
    },
    append(...c) {
      this.children.push(...c);
    },
    appendChild(c) {
      this.children.push(c);
      return c;
    },
    replaceChildren(...c) {
      this.children = c;
    },
  };
}

let runs = 0;
/** Loads a fresh copy of the page script; resolves once it has started. */
async function open({ search = "", fetch }) {
  const els = Object.fromEntries(
    ["search-input", "search-status", "search-results", "search-empty"].map((id) => [
      id,
      element(),
    ]),
  );
  els["search-empty"].classList.add("hidden");
  globalThis.document = {
    getElementById: (id) => els[id] ?? null,
    createElement: () => element(),
  };
  globalThis.location = { search };
  globalThis.fetch = fetch;
  await import(`${new URL(src, dist)}?run=${++runs}`);
  return {
    input: els["search-input"],
    status: els["search-status"],
    results: els["search-results"],
    empty: els["search-empty"],
  };
}

function later() {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject, fetch: () => promise };
}
const indexResponse = { ok: true, status: 200, json: async () => index };
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const DEBOUNCE = 150;

test("a ?q= link shows its results", async () => {
  const p = await open({ search: `?q=${TERM}`, fetch: async () => indexResponse });
  await settle();
  assert.equal(p.input.value, TERM);
  assert.equal(p.status.textContent, `${hits} results for "${TERM}"`);
  assert.equal(p.results.children.length, hits);
});

test("a query typed while the index loads is searched once it arrives", async () => {
  const res = later();
  const p = await open({ fetch: res.fetch });
  p.input.type(TERM);
  await settle(DEBOUNCE);
  res.resolve(indexResponse);
  await settle();
  assert.equal(p.status.textContent, `${hits} results for "${TERM}"`);
  assert.equal(p.results.children.length, hits);
});

test("typing while the index loads never claims 0 results", async () => {
  const res = later();
  const p = await open({ fetch: res.fetch });
  p.input.type(TERM);
  await settle(DEBOUNCE);
  assert.equal(p.status.textContent, "Loading…");
  assert.equal(p.results.children.length, 0);
  res.resolve(indexResponse);
  await settle();
});

test("?q= does not overwrite what the reader typed while the index loaded", async () => {
  const res = later();
  const p = await open({ search: "?q=zzzz", fetch: res.fetch });
  p.input.type(TERM);
  res.resolve(indexResponse);
  await settle();
  assert.equal(p.input.value, TERM);
  assert.equal(p.status.textContent, `${hits} results for "${TERM}"`);
});

for (const [name, fetch] of [
  ["offline", async () => Promise.reject(new TypeError("Failed to fetch"))],
  [
    "an HTML error page",
    async () => ({
      ok: false,
      status: 503,
      json: async () => JSON.parse("<!doctype html>"),
    }),
  ],
]) {
  test(`a failed index load (${name}) says so instead of staying on Loading…`, async () => {
    const p = await open({ fetch });
    await settle();
    assert.match(p.status.textContent, /couldn.t load/i);
    assert.equal(p.empty.classList.contains("hidden"), false);
    p.input.type(TERM);
    await settle(DEBOUNCE);
    assert.match(p.status.textContent, /couldn.t load/i);
  });
}
