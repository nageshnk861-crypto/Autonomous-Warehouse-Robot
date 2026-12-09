async function postJSON(url, payload) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { ok: res.ok, data: await res.json() };
  } catch {
    return { ok: false, data: null };
  }
}

export const dbApi = {
  async login(username, password) {
    return postJSON('/api/login', { username, password });
  },
  async getState() {
    try {
      const res = await fetch('/api/state');
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  },
  saveDropPointCount(dropPointCount) {
    return postJSON('/api/settings', { dropPointCount });
  },
  createTask(task) {
    return postJSON('/api/tasks', {
      id: task.id,
      packageId: task.packageId,
      robotId: task.robotId,
      dropPoint: task.dropPoint,
      status: task.status,
      createdTime: task.createdTime,
    });
  },
  updateTask(task) {
    return postJSON('/api/tasks/update', {
      id: task.id,
      status: task.status,
      completedTime: task.completedTime,
    });
  },
  updateRobot(robot) {
    return postJSON('/api/robots/update', {
      id: robot.id,
      status: robot.status,
      battery: robot.battery,
      gx: robot.gx,
      gz: robot.gz,
    });
  },
  logActivity(robotId, message, time) {
    return postJSON('/api/log', { robotId, message, time });
  },
};

