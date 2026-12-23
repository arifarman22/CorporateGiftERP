import { customerOpenItems } from "@/features/finance/server";
import { apiHandler, ok, parseId } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("finance:view", async (_r, { params }: Ctx) => ok(await customerOpenItems(parseId((await params).id, "Customer"))));
