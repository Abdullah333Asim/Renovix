// ─── Lightweight Per-Frame Wall Cutaway Opacity Registry ──────────────────────
// Updated by RoomShell in useFrame and read by wall-mounted FurnitureItem
// components in useFrame with zero React re-renders.

export interface WallCutawayEntry {
  opacity: number;
  clickThrough: boolean;
}

const wallCutawayMap = new Map<string, WallCutawayEntry>();

export function setWallCutawayState(
  wallKey: string,
  opacity: number,
  clickThrough: boolean,
): void {
  const existing = wallCutawayMap.get(wallKey);
  if (existing) {
    existing.opacity = opacity;
    existing.clickThrough = clickThrough;
  } else {
    wallCutawayMap.set(wallKey, { opacity, clickThrough });
  }
}

export function getWallCutawayState(wallKey: string): WallCutawayEntry | undefined {
  return wallCutawayMap.get(wallKey);
}

export function clearWallCutawayStates(): void {
  wallCutawayMap.clear();
}
