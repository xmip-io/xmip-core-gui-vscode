// Finding by what a thing is called: the toolboxes' tools and what is on the
// canvas are found by the one rule.

/** Whether a text holds every word of `query`, in any order and any case. */
export function holding(query: string): (text: string) => boolean {
  const words = query.toLowerCase().split(/\s+/).filter((word) => word !== "");
  return (text) => {
    const lower = text.toLowerCase();
    return words.every((word) => lower.includes(word));
  };
}

/** Something with a name, and what else is said of it. */
export interface Named {
  readonly id: string;
  readonly name: string;
  readonly more: string;
}

/** How well `name` answers `query`: called it, begins with it, holds it, or is only said to be it. */
function rank(name: string, query: string): number {
  const [is, asked] = [name.toLowerCase(), query.trim().toLowerCase()];
  return is === asked ? 0 : is.startsWith(asked) ? 1 : holding(query)(name) ? 2 : 3;
}

/** The ids of those `query` finds, the best named first; none for an empty query. */
export function sought(all: readonly Named[], query: string): readonly string[] {
  if (query.trim() === "") return [];
  const holds = holding(query);
  return all
    .filter((one) => holds(`${one.name} ${one.more}`))
    .toSorted((one, other) => rank(one.name, query) - rank(other.name, query))
    .map((one) => one.id);
}
