import { deleteAttachment, getAttachment } from "@/features/common/server";
import { apiHandler, noContent, parseId } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("authenticated", async (_r, { params }: Ctx, actor) => {
  const file = await getAttachment(parseId((await params).id, "Attachment"), actor);
  return new Response(Buffer.from(file.data), {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": `inline; filename="${encodeURIComponent(file.fileName)}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
});
export const DELETE = apiHandler("authenticated", async (_r, { params }: Ctx, actor) => {
  await deleteAttachment(parseId((await params).id, "Attachment"), actor);
  return noContent();
});
