import {
  CONFIG,
  ROBOT_COLORS,
  cellKey,
  gridToWorld,
  isWalkable,
} from './warehouse.js';
import { findPathBFS } from './pathfinding.js';
import { dbApi } from './api.js';

export class WarehouseSimulation {
  constructor(layout) {
    this.layout = layout;
    this.robots = [];
    this.tasks = []; // Full task history
    this.unassignedQueue = []; // For Auto mode smart assignment
    this.activityLog = [];

    this.autoMode = false; // Manual dispatch by default
    this.tickCount = 0;
    this.tickAccumulator = 0;
    this.tickProgress = 0; // 0..1 for smooth rendering between 0.5s ticks

    this.yieldEvents = 0;
    this.collisionCount = 0;
    this.taskSeq = 1;

    this._initRobots();
  }

  _initRobots() {
    this.layout.homeBases.forEach((home, idx) => {
      const num = idx + 1;
      const world = gridToWorld(home.gx, home.gz);
      this.robots.push({
        id: `R${num}`,
        num,
        name: `Robot ${num}`,
        color: ROBOT_COLORS[idx % ROBOT_COLORS.length],
        gx: home.gx,
        gz: home.gz,
        prevGx: home.gx,
        prevGz: home.gz,
        homeGx: home.gx,
        homeGz: home.gz,
        homeId: home.id,
        worldX: world.x,
        worldZ: world.z,
        heading: Math.PI, // facing North into warehouse
        battery: 100,
        status: 'free', // free | busy | charging
        subState: 'IDLE', // IDLE | TO_PKG | TO_DROP | TO_HOME | CHARGING | MANUAL | STEP_ASIDE
        carryingPkg: null,
        currentTask: null,
        queue: [], // per-robot unlimited order queue
        path: [],
        startDelayTicks: 0,
        stepAsideTicks: 0,
        redDot: false,
        stuckTicks: 0,
        tasksCompleted: 0,
        batteryUsed: 0,
        totalDeliveryTicks: 0,
        taskStartTick: 0,
        lastDeliverySec: null,
        lastReturnSec: null,
        lastTotalSec: null,
        activeCompletedTask: null,
      });
    });
    this._log(null, 'System initialized: 10 robots ready at H1–H10.');
  }

  _log(robotId, message) {
    const time = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    this.activityLog.unshift({ time, robotId: robotId || 'SYS', message });
    if (this.activityLog.length > 80) this.activityLog.pop();
    dbApi.logActivity(robotId, message, time);
  }

  /**
   * Dispatch a batch of orders from the 10-row Dispatch Screen with staggered start.
   * @param {Array<{robotId: string, packageId: number, dropId: string}>} orders
   */
  sendDispatchBatch(orders) {
    let stagger = 0;
    const summary = [];

    for (const item of orders) {
      const robot = this.robots.find((r) => r.id === item.robotId);
      const pkg = this.layout.packages.find((p) => p.id === Number(item.packageId));
      const drop = this.layout.dropPoints.find((d) => d.id === item.dropId);
      if (!robot || !pkg || !drop) continue;

      const task = {
        id: `T-${String(this.taskSeq++).padStart(3, '0')}`,
        packageId: pkg.id,
        packageName: pkg.name,
        pkg,
        robotId: robot.id,
        dropPoint: drop.id,
        drop,
        status: 'pending',
        queueOrder: robot.queue.length + 1,
        startDelay: stagger,
        createdTime: new Date().toLocaleTimeString(),
        completedTime: null,
      };

      pkg.assignedRobotId = robot.id;
      this.tasks.unshift(task);
      robot.queue.push(task);
      dbApi.createTask(task);

      if (robot.status === 'free' && robot.subState === 'IDLE') {
        robot.startDelayTicks = stagger;
        stagger += CONFIG.STAGGER_TICKS; // ~1s apart
      }
      summary.push(`${robot.id} → ${pkg.name} → ${drop.id}`);
      this._log(robot.id, `Queued ${task.id}: ${pkg.name} to ${drop.id}`);
    }

    return summary;
  }

  /**
   * Manual mode: click a robot, then click a walkable square to walk there via BFS.
   */
  sendManualMove(robotId, targetGx, targetGz) {
    const robot = this.robots.find((r) => r.id === robotId);
    if (!robot || !isWalkable(this.layout.grid, targetGx, targetGz)) return false;

    robot.status = 'busy';
    robot.subState = 'MANUAL';
    robot.currentTask = null;
    robot.carryingPkg = null;
    robot.startDelayTicks = 0;
    robot.stepAsideTicks = 0;
    robot.redDot = false;
    robot.path = findPathBFS(
      this.layout.grid,
      { gx: robot.gx, gz: robot.gz },
      { gx: targetGx, gz: targetGz }
    );
    this._log(robot.id, `Manual move to (${targetGx}, ${targetGz})`);
    return true;
  }

  /**
   * Auto mode: smart nearest-free-robot assignment with fair sharing.
   */
  enqueueAutoOrder(packageId, dropId) {
    const pkg = this.layout.packages.find((p) => p.id === Number(packageId));
    const drop = this.layout.dropPoints.find((d) => d.id === dropId);
    if (!pkg || !drop) return;

    const freeRobots = this.robots.filter(
      (r) => r.status === 'free' && r.battery >= CONFIG.LOW_BATTERY_LIMIT
    );
    if (freeRobots.length > 0) {
      // Score by distance + fair sharing (tasksCompleted * 3)
      freeRobots.sort((a, b) => {
        const da = Math.abs(a.gx - pkg.gx) + Math.abs(a.gz - pkg.gz) + a.tasksCompleted * 3;
        const db = Math.abs(b.gx - pkg.gx) + Math.abs(b.gz - pkg.gz) + b.tasksCompleted * 3;
        return da - db;
      });
      this.sendDispatchBatch([
        { robotId: freeRobots[0].id, packageId: pkg.id, dropId: drop.id },
      ]);
    } else {
      this.unassignedQueue.push({ packageId: pkg.id, dropId: drop.id });
    }
  }

  /**
   * Called every animation frame with scaled dt.
   * Executes discrete logic every 0.5s tick and interpolates smoothly in between.
   */
  update(dt) {
    this.tickAccumulator += dt;
    while (this.tickAccumulator >= CONFIG.TICK_SECONDS) {
      this.tickAccumulator -= CONFIG.TICK_SECONDS;
      this._stepTick();
    }
    this.tickProgress = this.tickAccumulator / CONFIG.TICK_SECONDS;

    // Smooth visual interpolation for 2D & 3D rendering
    for (const r of this.robots) {
      const from = gridToWorld(r.prevGx, r.prevGz);
      const to = gridToWorld(r.gx, r.gz);
      r.worldX = from.x + (to.x - from.x) * this.tickProgress;
      r.worldZ = from.z + (to.z - from.z) * this.tickProgress;
      if (r.gx !== r.prevGx || r.gz !== r.prevGz) {
        r.heading = Math.atan2(to.x - from.x, to.z - from.z);
      }
    }
  }

  _stepTick() {
    this.tickCount++;

    // Auto mode: assign any waiting unassigned orders to newly freed robots
    if (this.autoMode && this.unassignedQueue.length > 0) {
      const next = this.unassignedQueue.shift();
      this.enqueueAutoOrder(next.packageId, next.dropId);
    }

    // 1. Start queued jobs or handle charging
    for (const r of this.robots) {
      r.prevGx = r.gx;
      r.prevGz = r.gz;

      if (r.subState === 'CHARGING') {
        r.battery = Math.min(100, r.battery + CONFIG.CHARGE_PER_TICK);
        if (r.battery >= 100) {
          r.status = 'free';
          r.subState = 'IDLE';
          this._log(r.id, `Charged to 100% at ${r.homeId} (Free)`);
        }
        continue;
      }

      if (r.subState === 'IDLE' && r.queue.length > 0) {
        if (r.startDelayTicks > 0) {
          r.startDelayTicks--;
          continue;
        }
        const nextTask = r.queue[0];
        // Battery safety rule: check if robot can finish full round-trip
        const d1 = Math.abs(r.gx - nextTask.pkg.gx) + Math.abs(r.gz - nextTask.pkg.gz);
        const d2 = Math.abs(nextTask.pkg.gx - nextTask.drop.gx) + Math.abs(nextTask.pkg.gz - nextTask.drop.gz);
        const d3 = Math.abs(nextTask.drop.gx - r.homeGx) + Math.abs(nextTask.drop.gz - r.homeGz);
        const needed = (d1 + d2 + d3) * CONFIG.BATTERY_PER_SQUARE + 4;

        if (r.battery < CONFIG.LOW_BATTERY_LIMIT || r.battery < needed) {
          r.status = 'charging';
          r.subState = 'CHARGING';
          this._log(r.id, `Low battery (${Math.round(r.battery)}%), charging before ${nextTask.id}`);
          continue;
        }

        // Start task!
        r.queue.shift();
        r.currentTask = nextTask;
        nextTask.status = 'running';
        nextTask.startTick = this.tickCount;
        nextTask.deliveryTimeSec = null;
        nextTask.returnTimeSec = null;
        nextTask.totalTimeSec = null;
        r.status = 'busy';
        r.subState = 'TO_PKG';
        r.taskStartTick = this.tickCount;
        r.path = findPathBFS(
          this.layout.grid,
          { gx: r.gx, gz: r.gz },
          { gx: nextTask.pkg.gx, gz: nextTask.pkg.gz },
          this._getRestingBlockedSet(r)
        );
        this._log(r.id, `Started ${nextTask.id} → ${nextTask.packageName}`);
      }
    }

    // 2. Move each working robot 1 square with Look-Ahead Collision Avoidance
    const occupied = new Set(this.robots.map((r) => cellKey(r.gx, r.gz)));

    // Process lower-numbered robots first so they get priority
    const ordered = [...this.robots].sort((a, b) => a.num - b.num);

    for (const r of ordered) {
      if (r.subState === 'IDLE' || r.subState === 'CHARGING') continue;

      // If stepping aside (red dot), wait ~3 ticks then re-plan BFS
      if (r.stepAsideTicks > 0) {
        r.stepAsideTicks--;
        if (r.stepAsideTicks === 0) {
          r.redDot = false;
          this._replanRobot(r);
        }
        continue;
      }

      if (r.path.length === 0) {
        this._onReachedGoal(r);
        continue;
      }

      const nextCell = r.path[0];
      const nextKey = cellKey(nextCell.gx, nextCell.gz);

      // Check look-ahead against other robots within 2 squares
      const conflict = this._findLookAheadConflict(r, nextCell);

      if (conflict) {
        this.yieldEvents++;
        if (r.num > conflict.num) {
          // Higher-numbered robot steps aside to a free square!
          const sideCell = this._findFreeSideCell(r, conflict, occupied);
          if (sideCell) {
            occupied.delete(cellKey(r.gx, r.gz));
            r.gx = sideCell.gx;
            r.gz = sideCell.gz;
            occupied.add(cellKey(r.gx, r.gz));
            r.redDot = true;
            r.stepAsideTicks = CONFIG.STEP_ASIDE_WAIT_TICKS;
            r.battery = Math.max(0, r.battery - CONFIG.BATTERY_PER_SQUARE);
            r.batteryUsed += CONFIG.BATTERY_PER_SQUARE;
            continue;
          }
        }
        // Otherwise wait 1 tick; if stuck too long, re-plan around resting/blocking robots
        r.stuckTicks++;
        if (r.stuckTicks >= 3) {
          r.stuckTicks = 0;
          this._replanRobot(r, occupied);
        }
        continue;
      }

      // If nextCell is currently occupied by a stationary/resting robot, re-plan around it
      if (occupied.has(nextKey)) {
        r.stuckTicks++;
        if (r.stuckTicks >= 2) {
          r.stuckTicks = 0;
          this._replanRobot(r, occupied);
        }
        continue;
      }

      // Move 1 square!
      occupied.delete(cellKey(r.gx, r.gz));
      r.gx = nextCell.gx;
      r.gz = nextCell.gz;
      occupied.add(nextKey);
      r.path.shift();
      r.stuckTicks = 0;
      r.battery = Math.max(0, r.battery - CONFIG.BATTERY_PER_SQUARE);
      r.batteryUsed += CONFIG.BATTERY_PER_SQUARE;

      if (r.path.length === 0) {
        this._onReachedGoal(r);
      }
    }

    // 3. Verify zero collisions
    const seen = new Set();
    for (const r of this.robots) {
      const k = cellKey(r.gx, r.gz);
      if (seen.has(k)) this.collisionCount++;
      seen.add(k);
    }
  }

  _findLookAheadConflict(robot, nextCell) {
    for (const other of this.robots) {
      if (other.id === robot.id) continue;
      if (other.subState === 'IDLE' || other.subState === 'CHARGING') continue;

      const dist = Math.abs(other.gx - robot.gx) + Math.abs(other.gz - robot.gz);
      if (dist > 2) continue;

      const otherNext = other.path[0];
      // Heading to the exact same square, or head-on swap
      const sameTarget =
        otherNext && otherNext.gx === nextCell.gx && otherNext.gz === nextCell.gz;
      const headOn =
        other.gx === nextCell.gx &&
        other.gz === nextCell.gz &&
        otherNext &&
        otherNext.gx === robot.gx &&
        otherNext.gz === robot.gz;

      if (sameTarget || headOn) return other;
    }
    return null;
  }

  _findFreeSideCell(robot, other, occupied) {
    const avoidKeys = new Set();
    for (let i = 0; i < Math.min(3, other.path.length); i++) {
      avoidKeys.add(cellKey(other.path[i].gx, other.path[i].gz));
    }
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dz] of dirs) {
      const sx = robot.gx + dx;
      const sz = robot.gz + dz;
      const sk = cellKey(sx, sz);
      if (
        isWalkable(this.layout.grid, sx, sz) &&
        !occupied.has(sk) &&
        !avoidKeys.has(sk)
      ) {
        return { gx: sx, gz: sz };
      }
    }
    return null;
  }

  _getRestingBlockedSet(selfRobot) {
    const blocked = new Set();
    for (const r of this.robots) {
      if (r.id === selfRobot.id) continue;
      if (r.subState === 'IDLE' || r.subState === 'CHARGING') {
        blocked.add(cellKey(r.gx, r.gz));
      }
    }
    return blocked;
  }

  _replanRobot(robot, extraBlocked = null) {
    const goal = this._getGoalForRobot(robot);
    if (!goal) return;
    const blocked = this._getRestingBlockedSet(robot);
    if (extraBlocked) {
      for (const k of extraBlocked) {
        if (k !== cellKey(robot.gx, robot.gz)) blocked.add(k);
      }
    }
    let path = findPathBFS(
      this.layout.grid,
      { gx: robot.gx, gz: robot.gz },
      goal,
      blocked
    );
    if (path.length === 0) {
      path = findPathBFS(this.layout.grid, { gx: robot.gx, gz: robot.gz }, goal);
    }
    robot.path = path;
  }

  _getGoalForRobot(robot) {
    if (robot.subState === 'TO_PKG' && robot.currentTask) {
      return { gx: robot.currentTask.pkg.gx, gz: robot.currentTask.pkg.gz };
    }
    if (robot.subState === 'TO_DROP' && robot.currentTask) {
      // Refresh drop point in case user changed Drop Point count live
      const liveDrop =
        this.layout.dropPoints.find((d) => d.id === robot.currentTask.dropPoint) ||
        this.layout.dropPoints[0];
      return { gx: liveDrop.gx, gz: liveDrop.gz };
    }
    if (robot.subState === 'TO_HOME') {
      return { gx: robot.homeGx, gz: robot.homeGz };
    }
    return null;
  }

  _onReachedGoal(robot) {
    if (robot.subState === 'TO_PKG' && robot.currentTask) {
      robot.carryingPkg = robot.currentTask.pkg;
      robot.carryingPkg.pickedUp = true;
      robot.subState = 'TO_DROP';
      const goal = this._getGoalForRobot(robot);
      robot.path = findPathBFS(
        this.layout.grid,
        { gx: robot.gx, gz: robot.gz },
        goal,
        this._getRestingBlockedSet(robot)
      );
      this._log(robot.id, `Picked up ${robot.carryingPkg.name}`);
    } else if (robot.subState === 'TO_DROP' && robot.currentTask) {
      const task = robot.currentTask;
      const deliverySec = Number(
        ((this.tickCount - (task.startTick ?? this.tickCount)) * CONFIG.TICK_SECONDS).toFixed(1)
      );
      task.status = 'done';
      task.completedTime = new Date().toLocaleTimeString();
      task.deliveryTimeSec = deliverySec;
      task.homeStartTick = this.tickCount;

      robot.lastDeliverySec = deliverySec;
      robot.activeCompletedTask = task;

      dbApi.updateTask(task);
      dbApi.updateRobot(robot);

      // Respawn package back at its shelf slot for continuous demoing
      if (robot.carryingPkg) {
        robot.carryingPkg.pickedUp = false;
        robot.carryingPkg.assignedRobotId = null;
      }
      robot.carryingPkg = null;
      robot.currentTask = null;
      robot.tasksCompleted++;
      robot.totalDeliveryTicks += this.tickCount - robot.taskStartTick;

      this._log(
        robot.id,
        `Delivered ${task.packageName} to ${task.dropPoint} in ${deliverySec}s. Returning to ${robot.homeId}`
      );
      robot.subState = 'TO_HOME';
      robot.path = findPathBFS(
        this.layout.grid,
        { gx: robot.gx, gz: robot.gz },
        { gx: robot.homeGx, gz: robot.homeGz },
        this._getRestingBlockedSet(robot)
      );
    } else if (robot.subState === 'TO_HOME') {
      if (robot.activeCompletedTask) {
        const t = robot.activeCompletedTask;
        const returnSec = Number(
          ((this.tickCount - (t.homeStartTick ?? this.tickCount)) * CONFIG.TICK_SECONDS).toFixed(1)
        );
        const totalSec = Number(
          ((this.tickCount - (t.startTick ?? this.tickCount)) * CONFIG.TICK_SECONDS).toFixed(1)
        );
        t.returnTimeSec = returnSec;
        t.totalTimeSec = totalSec;
        robot.lastReturnSec = returnSec;
        robot.lastTotalSec = totalSec;
        robot.activeCompletedTask = null;
        this._log(
          robot.id,
          `Docked at ${robot.homeId} in ${returnSec}s (Total round-trip: ${totalSec}s)`
        );
      } else {
        this._log(robot.id, `Docked at ${robot.homeId} — charging`);
      }
      robot.status = 'charging';
      robot.subState = 'CHARGING';
      dbApi.updateRobot(robot);
    } else if (robot.subState === 'MANUAL') {
      robot.status = 'free';
      robot.subState = 'IDLE';
      this._log(robot.id, `Manual move complete`);
    }
  }
}
