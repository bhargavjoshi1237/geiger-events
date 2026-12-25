// Pages a PostgREST select past the server's max_rows cap (1000 on Supabase). `build` returns a fresh, ordered query.
export async function selectAll(build, { page = 1000, max = 100000 } = {}) {
  const rows = [];
  for (let from = 0; from < max; from += page) {
    const { data, error } = await build().range(from, from + page - 1);
    if (error) return { data: null, error };
    rows.push(...(data || []));
    if (!data || data.length < page) break;
  }
  return { data: rows, error: null };
}

// Pages by id instead of offset, so late pages of a big table cost the same as the first. `build` returns a fresh, unordered query that selects id.
export async function selectAllById(build, { page = 1000, max = 100000 } = {}) {
  const rows = [];
  while (rows.length < max) {
    const query = rows.length ? build().gt("id", rows[rows.length - 1].id) : build();
    const { data, error } = await query.order("id").limit(page);
    if (error) return { data: null, error };
    rows.push(...(data || []));
    if (!data || data.length < page) break;
  }
  return { data: rows, error: null };
}
