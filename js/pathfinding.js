import { COLS, ROWS, cellKey, isWalkable } from './warehouse.js';

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * BFS Shortest Path on the 24x16 warehouse grid.
 * Spreads outward one square at a time like ripples in water,
 * guaranteeing the shortest path avoiding walls, shelves, and optional blocked cells.
 */
export function findPathBFS(grid, start, goal, blockedSet = null) {
  if (start.gx === goal.gx && start.gz === goal.gz) return [];
  if (!isWalkable(grid, goal.gx, goal.gz)) return [];

  const startKey = cellKey(start.gx, start.gz);
  const goalKey = cellKey(goal.gx, goal.gz);

  const queue = [{ gx: start.gx, gz: start.gz }];
  const visited = new Set([startKey]);
  const parent = new Map();

  while (queue.length > 0) {
    const curr = queue.shift();
    const currKey = cellKey(curr.gx, curr.gz);

    if (currKey === goalKey) {
      return reconstructPath(parent, curr, startKey);
    }

    for (const [dx, dz] of DIRS) {
      const nx = curr.gx + dx;
      const nz = curr.gz + dz;
      if (nx < 0 || nx >= COLS || nz < 0 || nz >= ROWS) continue;
      if (!isWalkable(grid, nx, nz)) continue;

      const nKey = cellKey(nx, nz);
      if (visited.has(nKey)) continue;
      if (blockedSet && blockedSet.has(nKey) && nKey !== goalKey) continue;

      visited.add(nKey);
      parent.set(nKey, curr);
      queue.push({ gx: nx, gz: nz });
    }
  }

  return []; // No path found
}

function reconstructPath(parent, goalNode, startKey) {
  const path = [];
  let curr = goalNode;
  while (curr && cellKey(curr.gx, curr.gz) !== startKey) {
    path.push({ gx: curr.gx, gz: curr.gz });
    curr = parent.get(cellKey(curr.gx, curr.gz));
  }
  return path.reverse();
}
