import { z } from "zod";
import { exchangeRate } from "@/features/common/exchange-rate";
import { apiHandler, ok } from "@/lib/api/handler";

const query = z.object({ currency: z.string().trim().toUpperCase().length(3), date: z.iso.date("Enter a date") });

/** GET ?currency=USD&date=2027-01-01 → the BDT rate of that day, to fill in a form. */
export const GET = apiHandler("authenticated", async (request) => {
  const { currency, date } = query.parse(Object.fromEntries(new URL(request.url).searchParams));
  return ok(await exchangeRate(currency, date));
});
