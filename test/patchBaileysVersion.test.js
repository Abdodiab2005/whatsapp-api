const assert = require("node:assert/strict");
const { mkdtemp, mkdir, readFile, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");

const loadScript = () => import("../scripts/patch-baileys-version.mjs");

async function fakeBaileys(revision) {
  const root = await mkdtemp(join(tmpdir(), "baileys-"));
  await mkdir(join(root, "lib/Defaults"), { recursive: true });
  await mkdir(join(root, "lib/Utils"), { recursive: true });
  await writeFile(
    join(root, "lib/Defaults/index.js"),
    `const version = [2, 3000, ${revision}];\nexport const DEFAULT = { version };\n`,
  );
  await writeFile(
    join(root, "lib/Utils/generics.js"),
    `const baileysVersion = [2, 3000, ${revision}];\n`,
  );
  return root;
}

const read = (root, file) => readFile(join(root, file), "utf8");
const quiet = (t) => t.mock.method(console, "log", () => {});

test("postinstall writes the live version into both Baileys literals", async (t) => {
  quiet(t);
  const { patchBaileysVersion } = await loadScript();
  const root = await fakeBaileys(1043857760);
  t.after(() => rm(root, { recursive: true, force: true }));

  await patchBaileysVersion({ root, fetchVersion: async () => 1056653580 });

  assert.match(
    await read(root, "lib/Defaults/index.js"),
    /\[2, 3000, 1056653580\]/,
  );
  assert.match(
    await read(root, "lib/Utils/generics.js"),
    /\[2, 3000, 1056653580\]/,
  );
});

test("postinstall keeps a newer bundled version and survives a failed fetch", async (t) => {
  quiet(t);
  const { patchBaileysVersion } = await loadScript();
  const root = await fakeBaileys(1056653580);
  t.after(() => rm(root, { recursive: true, force: true }));

  await patchBaileysVersion({ root, fetchVersion: async () => 1043857760 });
  await patchBaileysVersion({
    root,
    fetchVersion: async () => {
      throw new Error("offline");
    },
  });

  assert.match(
    await read(root, "lib/Defaults/index.js"),
    /\[2, 3000, 1056653580\]/,
  );
});

test("postinstall reads client_revision out of sw.js", async () => {
  const { parseRevision } = await loadScript();
  assert.equal(
    parseRevision('self.x=JSON.parse("{\\"client_revision\\":1056653580}")'),
    1056653580,
  );
  assert.throws(() => parseRevision("nothing"), /client_revision/);
});
