import { addAttachment, entityTypeSchema, listAttachments } from "@/features/common/server";
import { badRequest } from "@/lib/api/errors";
import { apiHandler, ok, parseId } from "@/lib/api/handler";

function target(url: URL) {
  const type = entityTypeSchema.safeParse(url.searchParams.get("entityType"));
  if (!type.success) throw badRequest("Unknown record type.");
  return { entityType: type.data, entityId: parseId(url.searchParams.get("entityId") ?? "", "Record") };
}

/** GET ?entityType=&entityId= lists files; POST multipart "file" attaches one. */
export const GET = apiHandler("authenticated", async (request, _c, actor) => {
  const { entityType, entityId } = target(new URL(request.url));
  return ok(await listAttachments(entityType, entityId, actor));
});
export const POST = apiHandler("authenticated", async (request, _c, actor) => {
  const { entityType, entityId } = target(new URL(request.url));
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw badRequest("Choose a file.");
  return ok(await addAttachment(entityType, entityId, file, actor), 201);
});
