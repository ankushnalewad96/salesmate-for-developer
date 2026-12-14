import { getConnector } from "./connectors/registry";
import type { ActionLogEntry, MarketplaceId, ProposedAction } from "./types";

/**
 * In-memory action log for the MVP. Replace with a database table
 * (see docs/ARCHITECTURE.md) before running more than one server instance.
 */
const g = globalThis as unknown as { __actionLog?: ActionLogEntry[] };
const log = (g.__actionLog ??= []);

export function getActionLog(): ActionLogEntry[] {
  return log.slice().reverse();
}

export async function applyActions(actions: ProposedAction[]): Promise<ActionLogEntry[]> {
  const byMp = new Map<MarketplaceId, ProposedAction[]>();
  for (const a of actions) byMp.set(a.marketplace, [...(byMp.get(a.marketplace) ?? []), a]);
  const results = (await Promise.all(Array.from(byMp, ([mp, list]) => getConnector(mp).applyActions(list)))).flat();
  log.push(...results);
  return results;
}
