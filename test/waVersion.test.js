const assert = require("node:assert/strict");
const test = require("node:test");
const {
  resetWaVersionCache,
  resolveWaVersion,
} = require("../src/utils/waVersion");
const { buildSocketOptions } = require("../src/whatsappClient");

const HOUR_MS = 60 * 60 * 1000;
const silentLogger = { info() {}, warn() {} };

function fakeFetch(...answers) {
  const calls = [];
  const fetchVersion = async (options) => {
    calls.push(options);
    return answers[Math.min(calls.length, answers.length) - 1];
  };
  return { calls, fetchVersion };
}

test.beforeEach(() => resetWaVersionCache());

test("the fetched WhatsApp Web version is used and reused for an hour", async () => {
  let clock = 0;
  const now = () => clock;
  const { calls, fetchVersion } = fakeFetch(
    { version: [2, 3000, 100], isLatest: true },
    { version: [2, 3000, 200], isLatest: true },
  );
  const options = { logger: silentLogger, fetchVersion, now };

  assert.deepEqual(await resolveWaVersion(options), [2, 3000, 100]);
  assert.ok(calls[0].signal instanceof AbortSignal);

  clock = HOUR_MS - 1;
  assert.deepEqual(await resolveWaVersion(options), [2, 3000, 100]);
  assert.equal(calls.length, 1);

  clock = HOUR_MS;
  assert.deepEqual(await resolveWaVersion(options), [2, 3000, 200]);
  assert.equal(calls.length, 2);
});

test("a failed fetch reuses the last fetched version", async () => {
  let clock = 0;
  const now = () => clock;
  const { fetchVersion } = fakeFetch(
    { version: [2, 3000, 100], isLatest: true },
    { version: [2, 3000, 1], isLatest: false, error: new Error("offline") },
  );
  const options = { logger: silentLogger, fetchVersion, now };

  await resolveWaVersion(options);
  clock = HOUR_MS;
  assert.deepEqual(await resolveWaVersion(options), [2, 3000, 100]);
});

test("with nothing fetched yet, a failure falls back to Baileys' default and is retried", async () => {
  const warnings = [];
  const logger = { info() {}, warn: (fields) => warnings.push(fields) };
  const { calls, fetchVersion } = fakeFetch(
    { version: [2, 3000, 1], isLatest: false, error: new Error("offline") },
    { version: [2, 3000, 100], isLatest: true },
  );

  assert.deepEqual(
    await resolveWaVersion({ logger, fetchVersion }),
    [2, 3000, 1],
  );
  assert.equal(warnings[0].reason, "offline");

  assert.deepEqual(
    await resolveWaVersion({ logger, fetchVersion }),
    [2, 3000, 100],
  );
  assert.equal(calls.length, 2);
});

test("the socket announces the resolved version", () => {
  const options = buildSocketOptions(
    { creds: {}, keys: { get: async () => ({}), set: async () => undefined } },
    [2, 3000, 100],
  );

  assert.deepEqual(options.version, [2, 3000, 100]);
});
