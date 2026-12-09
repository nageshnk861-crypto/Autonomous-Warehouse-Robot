import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { COLS, ROWS, CELL_SIZE, gridToWorld, worldToGrid } from './warehouse.js';

export class WarehouseScene {
  constructor(container, layout, robots, callbacks) {
    this.container = container;
    this.layout = layout;
    this.onSelectRobot = callbacks.onSelectRobot;
    this.onFloorClick = callbacks.onFloorClick;

    this.showPaths = true;
    this.selectedRobotId = null;
    this.followSelected = false;

    this.robotMeshes = new Map();
    this.pkgMeshes = new Map();
    this.dropGroup = new THREE.Group();
    this.pathLines = new Map();

    this._initRenderer();
    this._initLights();
    this._buildEnvironment();
    this.rebuildDropPoints();
    this._buildPackages();
    this._buildRobots(robots);
    this._initInteraction();
  }

  _initRenderer() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070b14);
    this.scene.fog = new THREE.FogExp2(0x070b14, 0.01);

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.1, 220);
    this.camera.position.set(0, 34, 34);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 90;

    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const nw = this.container.clientWidth;
    const nh = this.container.clientHeight;
    if (!nw || !nh) return;
    this.camera.aspect = nw / nh;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(nw, nh);
  }

  _initLights() {
    this.scene.add(new THREE.AmbientLight(0xcbd5e1, 0.8));

    const dir = new THREE.DirectionalLight(0xffffff, 1.3);
    dir.position.set(22, 38, 18);
    dir.castShadow = true;
    dir.shadow.mapSize.set(2048, 2048);
    const d = 34;
    dir.shadow.camera.left = -d;
    dir.shadow.camera.right = d;
    dir.shadow.camera.top = d;
    dir.shadow.camera.bottom = -d;
    this.scene.add(dir);
  }

  _buildEnvironment() {
    const floorW = COLS * CELL_SIZE;
    const floorD = ROWS * CELL_SIZE;

    // Floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(floorW, floorD),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.floorMesh = floor;
    this.scene.add(floor);

    // Grid lines
    const gridHelper = new THREE.GridHelper(
      Math.max(floorW, floorD),
      Math.max(COLS, ROWS),
      0x1e293b,
      0x162032
    );
    gridHelper.position.y = 0.01;
    this.scene.add(gridHelper);

    // Walls (Outer walls + Inner wall with gap)
    const wallGeo = new THREE.BoxGeometry(CELL_SIZE * 0.96, 2.2, CELL_SIZE * 0.96);
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.75,
    });
    for (const w of this.layout.walls) {
      const { x, z } = gridToWorld(w.gx, w.gz);
      const mesh = new THREE.Mesh(wallGeo, wallMat);
      mesh.position.set(x, 1.1, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }

    // 6 Shelf Blocks
    const postMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.5 });
    const shelfMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
    const postGeo = new THREE.BoxGeometry(0.1, 3.0, 0.1);
    const shelfGeo = new THREE.BoxGeometry(1.6, 0.08, 1.6);

    for (const sh of this.layout.shelves) {
      const { x, z } = gridToWorld(sh.gx, sh.gz);
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      for (const px of [-0.72, 0.72]) {
        for (const pz of [-0.72, 0.72]) {
          const post = new THREE.Mesh(postGeo, postMat);
          post.position.set(px, 1.5, pz);
          g.add(post);
        }
      }
      for (const sy of [0.8, 1.8, 2.8]) {
        const tier = new THREE.Mesh(shelfGeo, shelfMat);
        tier.position.y = sy;
        tier.castShadow = true;
        g.add(tier);
      }
      this.scene.add(g);
    }

    // 10 Home Bases & Charging Pads (H1..H10)
    for (const h of this.layout.homeBases) {
      const { x, z } = gridToWorld(h.gx, h.gz);
      const pad = new THREE.Mesh(
        new THREE.PlaneGeometry(1.75, 1.75),
        new THREE.MeshBasicMaterial({
          color: 0x10b981,
          transparent: true,
          opacity: 0.28,
        })
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(x, 0.02, z);
      this.scene.add(pad);
    }

    this.scene.add(this.dropGroup);
  }

  rebuildDropPoints() {
    while (this.dropGroup.children.length > 0) {
      this.dropGroup.remove(this.dropGroup.children[0]);
    }
    for (const d of this.layout.dropPoints) {
      const { x, z } = gridToWorld(d.gx, d.gz);
      const pad = new THREE.Mesh(
        new THREE.PlaneGeometry(1.8, 1.8),
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          transparent: true,
          opacity: 0.35,
        })
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(x, 0.025, z);
      this.dropGroup.add(pad);
    }
  }

  _buildPackages() {
    for (const pkg of this.layout.packages) {
      const { x, z } = gridToWorld(pkg.gx, pkg.gz);
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.75, 0.95),
        new THREE.MeshStandardMaterial({ color: pkg.color, roughness: 0.45 })
      );
      mesh.position.set(x, 0.38, z);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.pkgMeshes.set(pkg.id, mesh);
    }
  }

  _buildRobots(robots) {
    for (const r of robots) {
      const group = new THREE.Group();
      group.userData.robotId = r.id;

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(1.2, 0.38, 1.35),
        new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.5, roughness: 0.4 })
      );
      body.position.y = 0.25;
      body.castShadow = true;
      group.add(body);

      const led = new THREE.Mesh(
        new THREE.BoxGeometry(1.25, 0.09, 1.4),
        new THREE.MeshBasicMaterial({ color: r.color })
      );
      led.position.y = 0.34;
      group.add(led);

      // Carrying pod
      const podMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.65, 0.9),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45 })
      );
      podMesh.position.y = 0.78;
      podMesh.visible = false;
      group.add(podMesh);

      // Red-dot indicator when stepping aside
      const redDotMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xef4444 })
      );
      redDotMesh.position.set(0, 1.35, 0);
      redDotMesh.visible = false;
      group.add(redDotMesh);

      // Selection ring
      const ringMesh = new THREE.Mesh(
        new THREE.RingGeometry(0.95, 1.15, 28),
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
      );
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.03;
      ringMesh.visible = false;
      group.add(ringMesh);

      group.position.set(r.worldX, 0, r.worldZ);
      this.scene.add(group);
      this.robotMeshes.set(r.id, { group, podMesh, redDotMesh, ringMesh });

      const line = new THREE.Line(
        new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({ color: r.color, transparent: true, opacity: 0.75 })
      );
      this.scene.add(line);
      this.pathLines.set(r.id, line);
    }
  }

  _initInteraction() {
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      downPos = { x: e.clientX, y: e.clientY };
    });

    this.renderer.domElement.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;

      const rect = this.renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, this.camera);

      // 1. Check robot click
      const robotTargets = Array.from(this.robotMeshes.values()).map((r) => r.group);
      const rHits = raycaster.intersectObjects(robotTargets, true);
      if (rHits.length > 0) {
        let obj = rHits[0].object;
        while (obj && !obj.userData.robotId) obj = obj.parent;
        if (obj?.userData.robotId) {
          this.onSelectRobot?.(obj.userData.robotId);
          return;
        }
      }

      // 2. Check floor click (for Admin Manual Mode)
      const fHits = raycaster.intersectObject(this.floorMesh);
      if (fHits.length > 0) {
        const pt = fHits[0].point;
        const { gx, gz } = worldToGrid(pt.x, pt.z);
        this.onFloorClick?.(gx, gz);
      }
    });
  }

  setCameraPreset(mode) {
    this.followSelected = false;
    if (mode === 'overview') {
      this.camera.position.set(0, 34, 34);
      this.controls.target.set(0, 0, 0);
    } else if (mode === 'top') {
      this.camera.position.set(0, 50, 0.01);
      this.controls.target.set(0, 0, 0);
    }
    this.controls.update();
  }

  sync(sim) {
    // Sync packages visibility
    for (const pkg of this.layout.packages) {
      const m = this.pkgMeshes.get(pkg.id);
      if (m) m.visible = !pkg.pickedUp;
    }

    // Sync robots & paths
    for (const r of sim.robots) {
      const entry = this.robotMeshes.get(r.id);
      if (!entry) continue;

      entry.group.position.set(r.worldX, 0, r.worldZ);
      entry.group.rotation.y = r.heading;

      entry.podMesh.visible = Boolean(r.carryingPkg);
      if (r.carryingPkg) entry.podMesh.material.color.set(r.carryingPkg.color);

      entry.redDotMesh.visible = r.redDot;
      const isSelected = r.id === this.selectedRobotId;
      entry.ringMesh.visible = isSelected;

      if (isSelected && this.followSelected) {
        this.controls.target.lerp(new THREE.Vector3(r.worldX, 0.5, r.worldZ), 0.12);
      }

      const line = this.pathLines.get(r.id);
      if (this.showPaths && r.path.length > 0) {
        const pts = [new THREE.Vector3(r.worldX, 0.14, r.worldZ)];
        for (const p of r.path) {
          const cw = gridToWorld(p.gx, p.gz);
          pts.push(new THREE.Vector3(cw.x, 0.14, cw.z));
        }
        line.geometry.dispose();
        line.geometry = new THREE.BufferGeometry().setFromPoints(pts);
        line.visible = true;
      } else {
        line.visible = false;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
