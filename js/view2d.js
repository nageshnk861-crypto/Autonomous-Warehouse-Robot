import { COLS, ROWS, CELL_TYPE } from './warehouse.js';

export class Warehouse2DView {
  constructor(canvas, layout, onCellClick) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.layout = layout;
    this.onCellClick = onCellClick;
    this.selectedRobotId = null;
    this.showPaths = true;

    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const scaleX = this.canvas.width / rect.width;
      const scaleY = this.canvas.height / rect.height;
      const px = (e.clientX - rect.left) * scaleX;
      const py = (e.clientY - rect.top) * scaleY;
      const cellW = this.canvas.width / COLS;
      const cellH = this.canvas.height / ROWS;
      const gx = Math.floor(px / cellW);
      const gz = Math.floor(py / cellH);
      this.onCellClick?.(gx, gz);
    });
  }

  render(sim) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const cw = W / COLS;
    const ch = H / ROWS;

    ctx.clearRect(0, 0, W, H);

    // 1. Draw Grid Cells
    for (let z = 0; z < ROWS; z++) {
      for (let x = 0; x < COLS; x++) {
        const type = this.layout.grid[z][x];
        const px = x * cw;
        const py = z * ch;

        if (type === CELL_TYPE.WALL) {
          ctx.fillStyle = '#334155';
        } else if (type === CELL_TYPE.SHELF) {
          ctx.fillStyle = '#1e293b';
        } else if (type === CELL_TYPE.DROP) {
          ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
        } else if (type === CELL_TYPE.CHARGING) {
          ctx.fillStyle = 'rgba(16, 185, 129, 0.2)';
        } else {
          ctx.fillStyle = '#0b1220';
        }
        ctx.fillRect(px, py, cw, ch);

        ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px, py, cw, ch);

        if (type === CELL_TYPE.SHELF) {
          ctx.fillStyle = '#475569';
          ctx.fillRect(px + 4, py + 4, cw - 8, ch - 8);
        }
      }
    }

    // 2. Labels for Home Bases (H1..H10) & Drop Points (D1..Dn)
    ctx.font = 'bold 10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const h of this.layout.homeBases) {
      ctx.fillStyle = '#10b981';
      ctx.fillText(h.id, (h.gx + 0.5) * cw, (h.gz + 0.82) * ch);
    }

    for (const d of this.layout.dropPoints) {
      ctx.fillStyle = '#22d3ee';
      ctx.fillRect(d.gx * cw + 3, d.gz * ch + 3, cw - 6, ch - 6);
      ctx.fillStyle = '#04121d';
      ctx.fillText(d.id, (d.gx + 0.5) * cw, (d.gz + 0.5) * ch);
    }

    // 3. Packages (12 boxes)
    for (const pkg of this.layout.packages) {
      if (pkg.pickedUp) continue;
      const px = pkg.gx * cw;
      const py = pkg.gz * ch;
      ctx.fillStyle = pkg.color;
      ctx.fillRect(px + cw * 0.22, py + ch * 0.22, cw * 0.56, ch * 0.56);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + cw * 0.22, py + ch * 0.22, cw * 0.56, ch * 0.56);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 8px Inter, sans-serif';
      ctx.fillText(`B${pkg.id}`, px + cw * 0.5, py + ch * 0.52);
    }

    // 4. Dotted Planned BFS Routes
    if (this.showPaths) {
      for (const r of sim.robots) {
        if (r.path.length === 0) continue;
        ctx.save();
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo((r.gx + 0.5) * cw, (r.gz + 0.5) * ch);
        for (const p of r.path) {
          ctx.lineTo((p.gx + 0.5) * cw, (p.gz + 0.5) * ch);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // 5. Robots (10 robots with battery bar, package icon, and red-dot yield indicator)
    for (const r of sim.robots) {
      // Smooth interpolated grid coords
      const progress = sim.tickProgress;
      const igx = r.prevGx + (r.gx - r.prevGx) * progress;
      const igz = r.prevGz + (r.gz - r.prevGz) * progress;
      const cx = (igx + 0.5) * cw;
      const cy = (igz + 0.5) * ch;
      const radius = Math.min(cw, ch) * 0.36;

      // Selection halo
      if (r.id === this.selectedRobotId) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, radius + 4, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Robot circle
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      // Carrying package icon
      if (r.carryingPkg) {
        ctx.fillStyle = r.carryingPkg.color;
        ctx.fillRect(cx - 5, cy - 5, 10, 10);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx - 5, cy - 5, 10, 10);
      }

      // Robot ID label
      ctx.fillStyle = '#040914';
      ctx.font = 'bold 10px Inter, sans-serif';
      ctx.fillText(r.id, cx, cy);

      // Battery bar above robot
      const barW = cw * 0.7;
      const barH = 4;
      const bx = cx - barW / 2;
      const by = cy - radius - 7;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle =
        r.battery > 50 ? '#10b981' : r.battery > 20 ? '#f59e0b' : '#ef4444';
      ctx.fillRect(bx, by, (barW * r.battery) / 100, barH);

      // Red dot when stepping aside (Collision Avoidance)
      if (r.redDot) {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(cx + radius * 0.75, cy - radius * 0.75, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

