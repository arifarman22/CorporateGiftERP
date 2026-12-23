import { getCompany, getGiftsSettings } from "@/features/admin/settings";
import { apiHandler, ok } from "@/lib/api/handler";

/** Company details and Corporate Gifts rules, for every signed-in user (forms, print headers). */
export const GET = apiHandler("authenticated", async () => ok({ company: await getCompany(), gifts: await getGiftsSettings() }));
