export const COLS = 24;
export const ROWS = 16;
export const CELL_SIZE = 2.0; // meters per grid square

export const CONFIG = {
  TICK_SECONDS: 0.5,        // 0.5s tick system
  LOW_BATTERY_LIMIT: 20,    // % below which robot charges first
  BATTERY_PER_SQUARE: 0.55, // % battery used per square moved
  CHARGE_PER_TICK: 7.5,     // % battery gained per tick at home base
  STAGGER_TICKS: 2,         // ~1 second apart between robot starts
  STEP_ASIDE_WAIT_TICKS: 3, // wait ~3 ticks when stepping aside
};

export const CELL_TYPE = {
  FLOOR: 0,
  WALL: 1,
  SHELF: 2,
  DROP: 3,
  CHARGING: 4,
};

export function cellKey(gx, gz) {
  return `${gx},${gz}`;
}

export function gridToWorld(gx, gz) {
  return {
    x: (gx - COLS / 2 + 0.5) * CELL_SIZE,
    z: (gz - ROWS / 2 + 0.5) * CELL_SIZE,
  };
}

export function worldToGrid(wx, wz) {
  return {
    gx: Math.floor(wx / CELL_SIZE + COLS / 2),
    gz: Math.floor(wz / CELL_SIZE + ROWS / 2),
  };
}

export const ROBOT_COLORS = [
  '#22d3ee', '#3b82f6', '#a855f7', '#ec4899', '#f97316',
  '#eab308', '#14b8a6', '#6366f1', '#84cc16', '#f43f5e',
];

const PACKAGE_COLORS = [
  '#f59e0b', '#38bdf8', '#a855f7', '#10b981', '#ec4899', '#f97316',
];

export function createWarehouseLayout(dropCount = 4) {
  const grid = Array.from({ length: ROWS }, () =>
    Array(COLS).fill(CELL_TYPE.FLOOR)
  );

  const walls = [];
  const shelves = [];
  const packages = [];
  const dropPoints = [];
  const homeBases = [];

  // 1. Outer Walls
  for (let x = 0; x < COLS; x++) {
    grid[0][x] = CELL_TYPE.WALL;
    grid[ROWS - 1][x] = CELL_TYPE.WALL;
    walls.push({ gx: x, gz: 0 }, { gx: x, gz: ROWS - 1 });
  }
  for (let z = 1; z < ROWS - 1; z++) {
    grid[z][0] = CELL_TYPE.WALL;
    grid[z][COLS - 1] = CELL_TYPE.WALL;
    walls.push({ gx: 0, gz: z }, { gx: COLS - 1, gz: z });
  }

  // 2. Inner Wall with a central gap (x = 12, z = 2..12 except gap at z = 7, 8)
  for (let z = 2; z <= 12; z++) {
    if (z === 7 || z === 8) continue; // central passage gap
    grid[z][12] = CELL_TYPE.WALL;
    walls.push({ gx: 12, gz: z });
  }

  // 3. 6 Shelf Blocks (3 on left side of inner wall, 3 on right side)
  const shelfBlocks = [
    // Left side blocks
    { xStart: 3, xEnd: 5, zStart: 4, zEnd: 5 },
    { xStart: 7, xEnd: 9, zStart: 4, zEnd: 5 },
    { xStart: 5, xEnd: 8, zStart: 9, zEnd: 10 },
    // Right side blocks
    { xStart: 14, xEnd: 16, zStart: 4, zEnd: 5 },
    { xStart: 18, xEnd: 20, zStart: 4, zEnd: 5 },
    { xStart: 15, xEnd: 18, zStart: 9, zEnd: 10 },
  ];

  let shelfIdx = 1;
  for (const blk of shelfBlocks) {
    for (let z = blk.zStart; z <= blk.zEnd; z++) {
      for (let x = blk.xStart; x <= blk.xEnd; x++) {
        grid[z][x] = CELL_TYPE.SHELF;
        shelves.push({ id: `SH-${shelfIdx++}`, gx: x, gz: z });
      }
    }
  }

  // 4. 12 Packages placed above and below the shelves (walkable pickup cells)
  const pkgCoords = [
    { gx: 4, gz: 3 }, { gx: 8, gz: 3 }, { gx: 4, gz: 6 },
    { gx: 8, gz: 6 }, { gx: 6, gz: 8 }, { gx: 7, gz: 11 },
    { gx: 15, gz: 3 }, { gx: 19, gz: 3 }, { gx: 15, gz: 6 },
    { gx: 19, gz: 6 }, { gx: 16, gz: 8 }, { gx: 17, gz: 11 },
  ];

  pkgCoords.forEach((pos, idx) => {
    packages.push({
      id: idx + 1,
      name: `Box-${String(idx + 1).padStart(2, '0')}`,
      gx: pos.gx,
      gz: pos.gz,
      homeGx: pos.gx,
      homeGz: pos.gz,
      color: PACKAGE_COLORS[idx % PACKAGE_COLORS.length],
      pickedUp: false,
      assignedRobotId: null,
    });
  });

  // 5. 10 Robot Home Bases & Charging Pads on the bottom row (z = 14, H1..H10)
  const homeXs = [2, 4, 6, 8, 10, 13, 15, 17, 19, 21];
  homeXs.forEach((gx, idx) => {
    const gz = 14;
    grid[gz][gx] = CELL_TYPE.CHARGING;
    homeBases.push({
      id: `H${idx + 1}`,
      robotNum: idx + 1,
      gx,
      gz,
    });
  });

  // 6. Dynamic Drop Points (1 to 8) on the right edge (x = 22)
  setDropPointsOnLayout({ grid, dropPoints }, dropCount);

  return { grid, walls, shelves, packages, dropPoints, homeBases };
}

export function setDropPointsOnLayout(layout, count) {
  const clamped = Math.max(1, Math.min(8, Number(count) || 4));
  // Clear previous drop points
  for (let z = 1; z < ROWS - 1; z++) {
    if (layout.grid[z][22] === CELL_TYPE.DROP) {
      layout.grid[z][22] = CELL_TYPE.FLOOR;
    }
  }
  layout.dropPoints.length = 0;

  // Spread drop points evenly along x = 22, z = 2..13
  const availableZs = [2, 3, 5, 6, 8, 9, 11, 12];
  for (let i = 0; i < clamped; i++) {
    const gz = availableZs[i];
    const gx = 22;
    layout.grid[gz][gx] = CELL_TYPE.DROP;
    layout.dropPoints.push({
      id: `D${i + 1}`,
      gx,
      gz,
    });
  }
}

export function isWalkable(grid, gx, gz) {
  if (gx < 0 || gx >= COLS || gz < 0 || gz >= ROWS) return false;
  const t = grid[gz][gx];
  return t !== CELL_TYPE.WALL && t !== CELL_TYPE.SHELF;
}
