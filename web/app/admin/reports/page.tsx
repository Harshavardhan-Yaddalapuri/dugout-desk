import { openReportStore, tokenMatches } from "@dugout-desk/api/reports";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const expected = process.env.ADMIN_TOKEN;
  const header = (await headers()).get("x-admin-token");
  const cookie = (await cookies()).get("admin_token")?.value ?? null;
  if (!tokenMatches(expected, header) && !tokenMatches(expected, cookie)) {
    notFound();
  }
  const rows = await openReportStore().list();
  return (
    <main>
      <h1>Reports</h1>
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            {row.cellPath} {row.createdAt} {row.valueShown} {row.note ?? ""}
          </li>
        ))}
      </ul>
    </main>
  );
}
