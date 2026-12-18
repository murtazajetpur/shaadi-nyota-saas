export async function readPagedRows<Row>(readPage: (from: number, to: number) => PromiseLike<{
  data: Row[] | null;
  error: { message: string } | null;
}>) {
  const pageSize = 500;
  const rows: Row[] = [];
  try {
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await readPage(offset, offset + pageSize - 1);
      if (error) return { rows: [], error: error.message };
      const page = data ?? [];
      rows.push(...page);
      if (page.length < pageSize) return { rows, error: '' };
    }
  } catch {
    return { rows: [], error: 'Could not load the complete list. Please try again.' };
  }
}
