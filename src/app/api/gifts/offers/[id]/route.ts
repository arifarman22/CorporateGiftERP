import { deleteOffer } from "@/features/gifts/server/inquiries";
import { apiHandler, noContent, parseId } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = apiHandler("gifts:edit", async (_r, { params }: Ctx) => {
  await deleteOffer(parseId((await params).id, "Supplier offer"));
  return noContent();
});
