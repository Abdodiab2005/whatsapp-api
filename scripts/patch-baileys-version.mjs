/**
 * postinstall: write the WhatsApp Web version WhatsApp serves today into the
 * version number Baileys bundles.
 *
 * WhatsApp closes a socket with 405 when its handshake announces a retired
 * version. The app already reads the live version before every connect
 * (waVersion.js). Two paths still use the bundled number: a makeWASocket()
 * call without `version`, and a connect whose live fetch failed. After this
 * runs, both use the version from install time.
 *
 * Patched literals:
 *   7.x  lib/Defaults/index.js             const version = [2, 3000, N]
 *   7.x  lib/Utils/generics.js             const baileysVersion = [2, 3000, N]
 *   6.x  lib/Defaults/baileys-version.json "version": [2, 3000, N]
 *
 * The install never fails because of this script. Offline, behind a firewall,
 * or on a Baileys layout it does not recognise, it prints one line and exits
 * 0. A newer number already in place is kept. Files are replaced through a
 * rename, so a pnpm store hard link is never written through.
 *
 * Run it again at any time: `node scripts/patch-baileys-version.mjs`.
 */
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const SW_URL = "https://web.whatsapp.com/sw.js";
const FETCH_TIMEOUT_MS = 15_000;
// The same pattern and headers as Baileys' fetchLatestWaWebVersion.
const CLIENT_REVISION = /\\?"client_revision\\?":\s*(\d+)/;
const HEADERS = {
  "sec-fetch-site": "none",
  "user-agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

export const TARGETS = [
  ["lib/Defaults/index.js", /(const version = \[2, 3000, )(\d+)(\])/],
  ["lib/Utils/generics.js", /(const baileysVersion = \[2, 3000, )(\d+)(\])/],
  [
    "lib/Defaults/baileys-version.json",
    /("version"\s*:\s*\[\s*2\s*,\s*3000\s*,\s*)(\d+)(\s*\])/,
  ],
];

const log = (message) => console.log(`[patch-baileys-version] ${message}`);

/**
 * @returns {string|null} the patched source, the same source when it already
 *   carries `revision` or a newer one, or null when the literal is absent
 */
export function patchSource(source, pattern, revision) {
  const match = source.match(pattern);
  if (!match) return null;
  if (Number(match[2]) >= revision) return source;
  return source.replace(pattern, `$1${revision}$3`);
}

/** @returns {number} the `N` in WhatsApp Web 2.3000.N */
export function parseRevision(swJs) {
  const match = swJs.match(CLIENT_REVISION);
  if (!match) throw new Error("sw.js has no client_revision");
  return Number(match[1]);
}

function findBaileys() {
  const require = createRequire(import.meta.url);
  for (const name of ["@whiskeysockets/baileys", "baileys"]) {
    try {
      return dirname(require.resolve(`${name}/package.json`));
    } catch {
      // not this name
    }
  }
  return null;
}

async function fetchRevision() {
  const response = await fetch(SW_URL, {
    headers: HEADERS,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`web.whatsapp.com answered HTTP ${response.status}`);
  }
  return parseRevision(await response.text());
}

async function replaceFile(path, contents) {
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, contents);
    await rename(temporary, path);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

export async function patchBaileysVersion({
  root = findBaileys(),
  fetchVersion = fetchRevision,
} = {}) {
  if (!root) return log("Baileys is not installed; nothing to patch.");

  let revision;
  try {
    revision = await fetchVersion();
  } catch (error) {
    return log(
      `Could not fetch the WhatsApp Web version (${error.message}). Baileys keeps its bundled one; the app still fetches the live version on connect.`,
    );
  }

  let updated = 0;
  let current = 0;
  for (const [file, pattern] of TARGETS) {
    const path = join(root, file);
    let source;
    try {
      source = await readFile(path, "utf8");
    } catch {
      continue; // this Baileys build has no such file
    }
    const next = patchSource(source, pattern, revision);
    if (next === null) continue;
    if (next === source) {
      current += 1;
      continue;
    }
    await replaceFile(path, next);
    updated += 1;
  }

  if (updated + current === 0) {
    return log(
      "No bundled version found in this Baileys build; nothing patched.",
    );
  }
  log(
    updated
      ? `Baileys now bundles WhatsApp Web 2.3000.${revision} (${updated} file(s) updated).`
      : `Baileys already bundles WhatsApp Web 2.3000.${revision} or newer.`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  patchBaileysVersion().catch((error) => log(`Skipped: ${error.message}`));
}
