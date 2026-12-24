import { GUESTS, projectRow } from "@/lib/control/guests/access";
import { dataRequestView, parseDataRequestStatus } from "@/lib/control/guests/views";
import { withControl } from "@/lib/control/http";
import { must, readJson } from "@/lib/control/scope";
import { ApiError } from "@/lib/staff_access/errors";

// PATCH { status } — moves the request along. The database refuses "Completed" until the data is downloaded or erased on the dashboard.
export async function PATCH(request, { params }) {
  const { requestId } = await params;
  return withControl(request, async (ctx) => {
    const patch = parseDataRequestStatus(await readJson(request));
    const scope = await projectRow(ctx, { table: "data_requests", id: requestId, permission: GUESTS, notFound: "Request not found." });
    const saved = await scope.db.from("data_requests").update(patch).eq("id", requestId).select("*").single();
    if (saved.error?.code === "23514") throw new ApiError("conflict", 409, `${saved.error.message} Do that on the Events dashboard.`);
    const row = must(saved, "dataRequests.update");
    return { request: dataRequestView(row) };
  });
}
