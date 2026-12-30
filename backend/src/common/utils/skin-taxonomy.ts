/** A taxonomy label with the canonical option it was merged into (null when it is canonical itself). */
export interface AliasableLabel {
  id: string;
  code: string;
  name: string;
  canonical?: { id: string; code: string; name: string } | null;
}

/**
 * Replaces merged (alias) options by their canonical option and removes the duplicates this creates, keeping order.
 * Stored answers and tags are never rewritten; aliases are resolved when they are read.
 */
export function canonicalLabels<T extends AliasableLabel>(labels: readonly T[]): Array<Omit<T, 'canonical'>> {
  const byId = new Map<string, Omit<T, 'canonical'>>();
  for (const { canonical, ...label } of labels) {
    const resolved = canonical ? ({ ...label, ...canonical } as Omit<T, 'canonical'> & { id: string }) : label;
    const id = (resolved as { id: string }).id;
    if (!byId.has(id)) byId.set(id, resolved);
  }
  return [...byId.values()];
}
