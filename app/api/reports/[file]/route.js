import { FILE_DAYS, FILE_PURPOSE } from "@/lib/analytics/send_reports";
import { readSignedId } from "@/lib/events/page_access/signed_id";
import { adminClient } from "@/lib/supabase/admin";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const gone = () => new Response("This link has expired or isn't right. Ask for the report again, or open Analytics in Geiger Events.", { status: 404, headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" } });

// GET /api/reports/<signed id>: the CSV behind a scheduled report's email, for 30 days and only while the report exists.
export async function GET(_request, { params }) {
  const { file } = await params;
  const id = readSignedId(FILE_PURPOSE, file);
  const sb = adminClient();
  if (!id || !sb) return gone();
  const since = new Date(Date.now() - FILE_DAYS * 86_400_000).toISOString();
  const { data, error } = await sb.from("report_sends").select("file,file_name,analytics_records!inner(deleted_at)").eq("id", id).gte("created_at", since).is("analytics_records.deleted_at", null).maybeSingle();
  if (error) console.error("[reports.file]", error.message);
  if (!data?.file) return gone();
  return new Response(`\ufeff${data.file}`, { headers: { ...HEADERS, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${data.file_name || "report.csv"}"` } });
}
