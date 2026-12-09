import { USER_AGENT } from "../config.js";
import { createFetchTransport, DiskCache, MlbClient, systemClock } from "../mlb/client.js";
import { recordDate } from "../mlb/record.js";
import { defaultCacheDir } from "../paths.js";

const dateFlag = process.argv.indexOf("--date");
const date = dateFlag >= 0 ? process.argv[dateFlag + 1] : undefined;
if (!date) {
  console.error("usage: pnpm fixtures:record --date YYYY-MM-DD");
  process.exit(1);
}

const cacheDir = defaultCacheDir();
const client = new MlbClient({
  transport: createFetchTransport(),
  cache: new DiskCache(cacheDir),
  clock: systemClock,
  userAgent: USER_AGENT,
  onLive(entry) {
    console.log(`${entry.at} ${entry.status} ${entry.bytes} ${entry.url}`);
  },
});

const urls = await recordDate(date, client);
console.log(`cached ${urls.length} url(s) under ${cacheDir}`);
