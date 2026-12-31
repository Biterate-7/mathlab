/** A link that holds the whole graph, after the # where no server sees it. Opening it adds the graph to a page. */
export const sharedLink = (origin: string, packed: string): string => `${origin}/#${packed}`;
