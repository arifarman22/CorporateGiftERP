const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** ?from=&to= as UTC dates; defaults to 1 January of this year → today. */
export function periodOf(url: URL) {
  const now = new Date();
  const fromRaw = url.searchParams.get("from");
  const toRaw = url.searchParams.get("to");
  const from = fromRaw && DATE.test(fromRaw) ? new Date(`${fromRaw}T00:00:00Z`) : new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const to = toRaw && DATE.test(toRaw) ? new Date(`${toRaw}T00:00:00Z`) : new Date(now.toISOString().slice(0, 10) + "T00:00:00Z");
  return { from, to };
}

export function dateParam(url: URL, name: string): Date | undefined {
  const raw = url.searchParams.get(name);
  return raw && DATE.test(raw) ? new Date(`${raw}T00:00:00Z`) : undefined;
}
