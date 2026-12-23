import { sampleUpdateSchema, updateSample } from "@/features/gifts/server/samples";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

/** Moves a sample to received / approved / rejected (with date, cost, customer feedback). */
export const PUT = apiHandler("gifts:edit", async (request, { params }: Ctx, actor) => ok(await updateSample(parseId((await params).id, "Sample"), await parseJson(request, sampleUpdateSchema), actor.id)));
