import { afterAll } from "vitest";
import { closeSharedPools } from "../src/db/pool.js";

const blockedFetch: typeof fetch = () => {
  throw new Error("network disabled during tests (fetch)");
};

globalThis.fetch = blockedFetch;

afterAll(async () => {
  await closeSharedPools();
});
