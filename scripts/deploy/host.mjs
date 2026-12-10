import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const command = process.argv[2];
const neonName = process.env.NEON_PROJECT_NAME?.trim() || "dugout-desk";
const vercelName = "dugout-desk";

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function requireTokens() {
  if (!process.env.VERCEL_TOKEN?.trim() || !process.env.NEON_API_KEY?.trim()) {
    fail("up.sh and down.sh need VERCEL_TOKEN and NEON_API_KEY in the environment. Nothing was changed.");
  }
}

async function neonFetch(pathname, init = {}) {
  const response = await fetch(`https://console.neon.tech/api/v2${pathname}`, {
    ...init,
    headers: {
      accept: "application/json",
      authorization: `Bearer ${process.env.NEON_API_KEY}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  return { status: response.status, text };
}

function parseJson(text, label) {
  try {
    return JSON.parse(text);
  } catch {
    fail(`${label} returned a body that was not JSON (status only, body omitted).`);
  }
}

async function findNeonProject() {
  const listed = await neonFetch("/projects");
  if (listed.status !== 200) {
    fail(`Neon project list failed with HTTP ${listed.status}.`);
  }
  const body = parseJson(listed.text, "Neon project list");
  const projects = Array.isArray(body.projects) ? body.projects : [];
  return projects.find((project) => project.name === neonName) ?? null;
}

function pooledUri(payload) {
  const entry = payload.connection_uris?.[0];
  const direct = entry?.connection_uri;
  const pooler = entry?.connection_parameters?.pooler_host;
  if (typeof direct !== "string" || typeof pooler !== "string") {
    return null;
  }
  const url = new URL(direct);
  url.hostname = pooler;
  return url.toString();
}

async function connectionUri(projectId) {
  const branches = await neonFetch(`/projects/${projectId}/branches`);
  if (branches.status !== 200) {
    fail(`Neon branch list failed with HTTP ${branches.status}.`);
  }
  const branchBody = parseJson(branches.text, "Neon branch list");
  const rows = Array.isArray(branchBody.branches) ? branchBody.branches : [];
  const branch = rows.find((row) => row.primary || row.default) ?? rows[0];
  if (!branch?.id) {
    fail("Neon project has no branch.");
  }
  const query = new URLSearchParams({
    branch_id: branch.id,
    database_name: "neondb",
    role_name: "neondb_owner",
    pooled: "true",
  });
  const uri = await neonFetch(`/projects/${projectId}/connection_uri?${query}`);
  if (uri.status !== 200) {
    fail(`Neon connection string failed with HTTP ${uri.status}.`);
  }
  const uriBody = parseJson(uri.text, "Neon connection string");
  if (typeof uriBody.uri !== "string") {
    fail("Neon connection string response had no uri field.");
  }
  return uriBody.uri;
}

async function neonUp() {
  const existing = await findNeonProject();
  if (existing) {
    const uri = await connectionUri(existing.id);
    await writeFile(process.argv[3], uri, { mode: 0o600 });
    process.stdout.write(`${existing.id}\n`);
    return;
  }
  const created = await neonFetch("/projects", {
    method: "POST",
    body: JSON.stringify({ project: { name: neonName, pg_version: 16 } }),
  });
  if (created.status !== 201 && created.status !== 200) {
    fail(`Neon project create failed with HTTP ${created.status}.`);
  }
  const body = parseJson(created.text, "Neon project create");
  const uri = pooledUri(body) ?? (body.project?.id ? await connectionUri(body.project.id) : null);
  if (!uri || !body.project?.id) {
    fail("Neon project create did not return a pooled connection string.");
  }
  await writeFile(process.argv[3], uri, { mode: 0o600 });
  process.stdout.write(`${body.project.id}\n`);
}

async function neonDown() {
  const existing = await findNeonProject();
  if (!existing) {
    process.stdout.write("neon project already absent\n");
    return;
  }
  const removed = await neonFetch(`/projects/${existing.id}`, { method: "DELETE" });
  if (removed.status !== 200 && removed.status !== 204 && removed.status !== 404) {
    fail(`Neon project delete failed with HTTP ${removed.status}.`);
  }
  process.stdout.write("neon project deleted\n");
}

function teamQuery() {
  const team = process.env.VERCEL_ORG_ID?.trim();
  return team ? `?teamId=${encodeURIComponent(team)}` : "";
}

async function vercelFetch(pathname, init = {}) {
  const response = await fetch(`https://api.vercel.com${pathname}`, {
    ...init,
    headers: {
      authorization: `Bearer ${process.env.VERCEL_TOKEN}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  return { status: response.status, text };
}

async function vercelProject() {
  const found = await vercelFetch(`/v9/projects/${encodeURIComponent(vercelName)}${teamQuery()}`);
  if (found.status === 200) {
    return parseJson(found.text, "Vercel project");
  }
  if (found.status !== 404) {
    fail(`Vercel project lookup failed with HTTP ${found.status}.`);
  }
  const created = await vercelFetch(`/v11/projects${teamQuery()}`, {
    method: "POST",
    body: JSON.stringify({
      name: vercelName,
      framework: "nextjs",
      rootDirectory: "web",
    }),
  });
  if (created.status !== 200 && created.status !== 201) {
    fail(`Vercel project create failed with HTTP ${created.status}.`);
  }
  return parseJson(created.text, "Vercel project create");
}

async function upsertEnv(projectId, key, value) {
  const listed = await vercelFetch(`/v9/projects/${projectId}/env${teamQuery()}`);
  if (listed.status !== 200) {
    fail(`Vercel env list failed with HTTP ${listed.status}.`);
  }
  const body = parseJson(listed.text, "Vercel env list");
  const envs = Array.isArray(body.envs) ? body.envs : [];
  const current = envs.find((row) => row.key === key && row.target?.includes("production"));
  if (current?.id) {
    const patched = await vercelFetch(
      `/v9/projects/${projectId}/env/${current.id}${teamQuery()}`,
      {
        method: "PATCH",
        body: JSON.stringify({ value, target: ["production"] }),
      },
    );
    if (patched.status !== 200) {
      fail(`Vercel env update for ${key} failed with HTTP ${patched.status}.`);
    }
    return;
  }
  const created = await vercelFetch(`/v10/projects/${projectId}/env${teamQuery()}`, {
    method: "POST",
    body: JSON.stringify({
      key,
      value,
      type: "encrypted",
      target: ["production"],
    }),
  });
  if (created.status !== 200 && created.status !== 201) {
    fail(`Vercel env create for ${key} failed with HTTP ${created.status}.`);
  }
}

async function removeEnv(projectId, key) {
  const listed = await vercelFetch(`/v9/projects/${projectId}/env${teamQuery()}`);
  if (listed.status !== 200) {
    fail(`Vercel env list failed with HTTP ${listed.status}.`);
  }
  const body = parseJson(listed.text, "Vercel env list");
  const envs = Array.isArray(body.envs) ? body.envs : [];
  for (const row of envs) {
    if (row.key !== key || !row.id) {
      continue;
    }
    const removed = await vercelFetch(`/v9/projects/${projectId}/env/${row.id}${teamQuery()}`, {
      method: "DELETE",
    });
    if (removed.status !== 200 && removed.status !== 204 && removed.status !== 404) {
      fail(`Vercel env delete for ${key} failed with HTTP ${removed.status}.`);
    }
  }
}

async function vercelUp() {
  const project = await vercelProject();
  const projectId = project.id;
  const orgId = project.accountId ?? process.env.VERCEL_ORG_ID ?? "";
  if (!projectId) {
    fail("Vercel project response had no id.");
  }
  const opened = await vercelFetch(`/v9/projects/${projectId}${teamQuery()}`, {
    method: "PATCH",
    body: JSON.stringify({
      rootDirectory: "web",
      framework: "nextjs",
      ssoProtection: null,
      passwordProtection: null,
    }),
  });
  if (opened.status !== 200) {
    fail(`Vercel project update failed with HTTP ${opened.status}.`);
  }
  const databaseUrl = await import("node:fs").then((fs) =>
    fs.readFileSync(process.argv[3], "utf8").trim(),
  );
  const adminToken = await import("node:fs").then((fs) =>
    fs.readFileSync(process.argv[4], "utf8").trim(),
  );
  const origin = process.argv[5];
  await upsertEnv(projectId, "DATABASE_URL", databaseUrl);
  await upsertEnv(projectId, "ADMIN_TOKEN", adminToken);
  await upsertEnv(projectId, "DATA_MODE", "postgres");
  await upsertEnv(projectId, "SITE_ORIGIN", origin);
  await removeEnv(projectId, "LIVE_POLL");
  const dir = path.join(process.cwd(), ".vercel");
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, "project.json"),
    JSON.stringify({ projectId, orgId }, null, 2),
    { mode: 0o600 },
  );
  process.stdout.write(`${projectId}\n`);
}

async function vercelDown() {
  const found = await vercelFetch(`/v9/projects/${encodeURIComponent(vercelName)}${teamQuery()}`);
  if (found.status === 404) {
    process.stdout.write("vercel project already absent\n");
    return;
  }
  if (found.status !== 200) {
    fail(`Vercel project lookup failed with HTTP ${found.status}.`);
  }
  const project = parseJson(found.text, "Vercel project");
  const removed = await vercelFetch(`/v9/projects/${project.id}${teamQuery()}`, {
    method: "DELETE",
  });
  if (removed.status !== 200 && removed.status !== 204 && removed.status !== 404) {
    fail(`Vercel project delete failed with HTTP ${removed.status}.`);
  }
  process.stdout.write("vercel project deleted\n");
}

requireTokens();

if (command === "neon-up") {
  await neonUp();
} else if (command === "neon-down") {
  await neonDown();
} else if (command === "vercel-up") {
  await vercelUp();
} else if (command === "vercel-down") {
  await vercelDown();
} else {
  fail(`unknown deploy command ${command ?? ""}`);
}
