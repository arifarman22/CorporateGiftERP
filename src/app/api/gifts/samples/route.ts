import { createSample, listSamples, sampleSchema } from "@/features/gifts/server/samples";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("gifts:view", async () => ok(await listSamples()));
export const POST = apiHandler("gifts:create", async (request, _c, actor) => ok(await createSample(await parseJson(request, sampleSchema), actor.id), 201));
