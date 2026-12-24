import { activitySchema, addActivity, entityTypeSchema, listActivities } from "@/features/common/server";
import { badRequest } from "@/lib/api/errors";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

/** GET ?entityType=&entityId= — notes and follow-ups on a record. */
export const GET = apiHandler("authenticated", async (request, _c, actor) => {
  const url = new URL(request.url);
  const type = entityTypeSchema.safeParse(url.searchParams.get("entityType"));
  if (!type.success) throw badRequest("Unknown record type.");
  return ok(await listActivities(type.data, parseId(url.searchParams.get("entityId") ?? "", "Record"), actor));
});
export const POST = apiHandler("authenticated", async (request, _c, actor) => ok(await addActivity(await parseJson(request, activitySchema), actor), 201));
