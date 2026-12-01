const { fetchLatestWaWebVersion } = require("@whiskeysockets/baileys");

/**
 * The WhatsApp Web version a new socket announces in its handshake.
 *
 * Baileys rc14 ships with a fixed version number. WhatsApp retires old
 * versions, and a socket that announces a retired one is closed with status
 * 405 before any QR code or login. This asks web.whatsapp.com for the version
 * it serves today, so the number in the handshake never goes stale.
 *
 * A fetched version is reused for one hour, so the reconnect loop does not
 * download sw.js on every attempt. A failed fetch is not cached: the next
 * connect tries again. Until then the last fetched version is used, and
 * Baileys' bundled version only when nothing was ever fetched.
 *
 * The request is Baileys' own global `fetch`, so `HTTP(S)_PROXY` applies to
 * it the same way it applies to the socket.
 */

const FETCH_TIMEOUT_MS = 10_000;
const CACHE_TTL_MS = 60 * 60 * 1000;

let lastFetched = null; // { version, fetchedAt }

async function resolveWaVersion({
  logger = console,
  fetchVersion = fetchLatestWaWebVersion,
  now = Date.now,
} = {}) {
  if (lastFetched && now() - lastFetched.fetchedAt < CACHE_TTL_MS) {
    return lastFetched.version;
  }

  const { version, isLatest, error } = await fetchVersion({
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (isLatest) {
    lastFetched = { version, fetchedAt: now() };
    logger.info({ version: version.join(".") }, "Using WhatsApp Web version");
    return version;
  }

  const reason = error?.message || "unknown error";
  if (lastFetched) {
    logger.warn(
      { reason, version: lastFetched.version.join(".") },
      "Could not fetch the WhatsApp Web version; reusing the last one",
    );
    return lastFetched.version;
  }

  logger.warn(
    { reason, version: version.join(".") },
    "Could not fetch the WhatsApp Web version; using the Baileys default, which WhatsApp may refuse with 405",
  );
  return version;
}

/** Test hook: forget the cached version. */
function resetWaVersionCache() {
  lastFetched = null;
}

module.exports = { resolveWaVersion, resetWaVersionCache };
