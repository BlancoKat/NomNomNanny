/**
 * Filter the My Foods list by name as the search box changes.
 *
 * Names are edited in a textarea, so a line break is treated as a space.
 * A blank query keeps the full list. `keepIds` holds the row whose name is
 * being edited, so that row is not removed while the caret is still in it.
 */
export type NamedFood = {
  id: number;
  name: string;
};

function foldFoodName(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function foodNameMatches(name: string, query: string): boolean {
  const needle = foldFoodName(query);
  if (!needle) return true;
  return foldFoodName(name).includes(needle);
}

export function filterFoodsByName<T extends NamedFood>(
  foods: readonly T[],
  query: string,
  keepIds: readonly number[] = [],
): T[] {
  const keep = keepIds.length > 0 ? new Set(keepIds) : null;
  return foods.filter(
    (food) => foodNameMatches(food.name, query) || (keep?.has(food.id) ?? false),
  );
}
