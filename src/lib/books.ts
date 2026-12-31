import type { Tx } from "@/lib/prisma/client";

export interface Books {
  /** Last day of the closed period ("YYYY-MM-DD"): nothing can be posted on or before it. */
  closedTo: string | null;
}

export async function getBooks(client: Tx): Promise<Books> {
  const row = await client.setting.findUnique({ where: { key: "books" } });
  return { closedTo: (row?.value as Partial<Books> | undefined)?.closedTo ?? null };
}
