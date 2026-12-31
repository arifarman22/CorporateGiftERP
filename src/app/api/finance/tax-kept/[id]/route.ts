import { certificateSchema, saveCertificates } from "@/features/finance/server";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = apiHandler("finance:edit", async (request, { params }: Ctx) => ok(await saveCertificates(parseId((await params).id, "Receipt"), await parseJson(request, certificateSchema))));
