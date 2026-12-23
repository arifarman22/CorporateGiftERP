import { z } from "zod";
import { companySchema, giftsSettingsSchema, saveSettings } from "@/features/admin/settings";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const PUT = apiHandler("admin:edit", async (request) => ok(await saveSettings(await parseJson(request, z.object({ company: companySchema, gifts: giftsSettingsSchema })))));
