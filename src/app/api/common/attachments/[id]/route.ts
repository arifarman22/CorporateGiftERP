import { deleteAttachment, getAttachment } from "@/features/common/server";
import { apiHandler, noContent, parseId } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("authenticated", async (_r, { params }: Ctx) => {
  const file = await getAttachment(parseId((await params).id, "Attachment"));
  return new Response(Buffer.from(file.data), {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": `inline; filename="${encodeURIComponent(file.fileName)}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
});
export const DELETE = apiHandler("gifts:delete", async (_r, { params }: Ctx) => {
  await deleteAttachment(parseId((await params).id, "Attachment"));
  return noContent();
});
