import * as THREE from 'three';

const EYE_HEIGHT = 1.68;
const PLAYER_RADIUS = 0.38;
const PLAYER_BODY_MIN_OFFSET = 0.35;
const PLAYER_BODY_MAX_OFFSET = 1.65;

const WALK_SPEED = 4.6;
const SPRINT_SPEED = 8.2;
const MOVE_ACCEL = 14.0;
const FLOOR_LERP_RATE = 16.0;

const GRAVITY = -16.0;
const JUMP_VELOCITY = 5.2;
const STEP_DOWN_SNAP_LIMIT = 0.65;

const HEAD_BOB_AMPLITUDE = 0.032;
const HEAD_BOB_FREQ_WALK = 8.2;
const HEAD_BOB_FREQ_SPRINT = 11.4;

const LOOK_SENSITIVITY_LOCKED = 0.0022;
const LOOK_SENSITIVITY_DRAG = 0.0036;
const MAX_PITCH = Math.PI * 0.475; // ~85.5 deg
const DOOR_PROMPT_RADIUS = 2.6;
const WORLD_BOUND_RADIUS = 240;

/**
 * Extracts normalized AABB bounds from either a THREE.Box3 / { min, max }
 * object or a flat { minX, maxX, minY, maxY, minZ, maxZ } descriptor.
 */
function extractBox(entry) {
  if (!entry) return null;
  const src = entry.box || entry;
  if (src.min && src.max) {
    return {
      minX: src.min.x,
      maxX: src.max.x,
      minY: src.min.y ?? -Infinity,
      maxY: src.max.y ?? Infinity,
      minZ: src.min.z,
      maxZ: src.max.z,
    };
  }
  if (typeof src.minX === 'number' && typeof src.maxX === 'number') {
    return {
      minX: src.minX,
      maxX: src.maxX,
      minY: typeof src.minY === 'number' ? src.minY : -Infinity,
      maxY: typeof src.maxY === 'number' ? src.maxY : Infinity,
      minZ: src.minZ,
      maxZ: src.maxZ,
    };
  }
  return null;
}

function toVec3(input, fallbackX = 0, fallbackY = 0, fallbackZ = 0) {
  if (!input) return { x: fallbackX, y: fallbackY, z: fallbackZ };
  if (Array.isArray(input)) {
    return {
      x: Number(input[0]) || 0,
      y: Number(input[1]) || 0,
      z: Number(input[2]) || 0,
    };
  }
  return {
    x: typeof input.x === 'number' ? input.x : fallbackX,
    y: typeof input.y === 'number' ? input.y : fallbackY,
    z: typeof input.z === 'number' ? input.z : fallbackZ,
  };
}

function isEditableElement(target) {
  if (!target || !target.tagName) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

export class FirstPersonController {
  constructor({ camera, domElement, onExit, onHudUpdate } = {}) {
    this.camera = camera;
    this.domElement = domElement;
    this.onExit = typeof onExit === 'function' ? onExit : null;
    this.onHudUpdate = typeof onHudUpdate === 'function' ? onHudUpdate : null;

    this.active = false;
    this.buildingRef = null;

    // Player spatial state (feet position)
    this.position = new THREE.Vector3(0, 0, 0);
    this.velocity = new THREE.Vector3(0, 0, 0);
    this.vy = 0;
    this.isGrounded = true;

    // Look angles (YXZ order)
    this.yaw = 0;
    this.pitch = 0;

    // Head-bob state
    this.bobPhase = 0;
    this.bobOffset = 0;

    // Input state
    this.keys = new Set();
    this.isDragging = false;
    this.dragDistance = 0;
    this.lastMouseX = 0;
    this.lastMouseY = 0;
    this.isPointerLocked = false;

    // HUD diff cache
    this._lastFloorLabel = null;
    this._lastPrompt = null;

    // Reusable scratch vectors
    this._doorWorldPos = new THREE.Vector3();
    this._playerFootVec = new THREE.Vector3();

    // Bound event handlers
    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onKeyUp = this._handleKeyUp.bind(this);
    this._onMouseDown = this._handleMouseDown.bind(this);
    this._onMouseMove = this._handleMouseMove.bind(this);
    this._onMouseUp = this._handleMouseUp.bind(this);
    this._onPointerLockChange = this._handlePointerLockChange.bind(this);
    this._onWindowBlur = this._handleWindowBlur.bind(this);
  }

  enter({ position, lookAt, buildingRef } = {}) {
    this.buildingRef = buildingRef ?? this.buildingRef ?? null;

    const startPos = toVec3(position, 0, 0, 6);
    this.position.set(startPos.x, startPos.y, startPos.z);

    // If a building is present and no explicit Y was given, snap feet to floor height
    if (this.buildingRef?.getFloorHeightAt) {
      const floorY = this.buildingRef.getFloorHeightAt(
        this.position.x,
        this.position.z,
        this.position.y
      );
      if (typeof floorY === 'number' && Number.isFinite(floorY) && Math.abs(floorY - this.position.y) < 0.75) {
        this.position.y = floorY;
      }
    }

    this.velocity.set(0, 0, 0);
    this.vy = 0;
    this.isGrounded = true;
    this.bobPhase = 0;
    this.bobOffset = 0;
    this.keys.clear();
    this.isDragging = false;
    this.dragDistance = 0;

    // Compute initial yaw/pitch from eye position toward lookAt
    const eyeX = this.position.x;
    const eyeY = this.position.y + EYE_HEIGHT;
    const eyeZ = this.position.z;

    if (lookAt) {
      const target = toVec3(lookAt, 0, eyeY, 0);
      const dx = target.x - eyeX;
      const dy = target.y - eyeY;
      const dz = target.z - eyeZ;
      const horiz = Math.hypot(dx, dz);
      if (horiz > 1e-5 || Math.abs(dy) > 1e-5) {
        this.yaw = Math.atan2(-dx, -dz);
        this.pitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.max(horiz, 1e-5)), -MAX_PITCH, MAX_PITCH);
      }
    } else {
      this.yaw = 0;
      this.pitch = 0;
    }

    if (!this.active) {
      this.active = true;
      this._attachListeners();
    }

    this._lastFloorLabel = null;
    this._lastPrompt = null;

    this._applyCameraTransform();
    this._emitHudUpdate(true);
  }

  exit() {
    if (!this.active) return;
    this.active = false;

    this.keys.clear();
    this.velocity.set(0, 0, 0);
    this.vy = 0;
    this.isDragging = false;

    if (this.domElement && document.pointerLockElement === this.domElement) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore pointer lock exit errors in restricted webviews
      }
    }
    this.isPointerLocked = false;

    if (this.domElement) {
      this.domElement.style.cursor = '';
    }

    this._detachListeners();

    if (this.onExit) {
      this.onExit();
    }
  }

  setBuilding(buildingRef) {
    this.buildingRef = buildingRef || null;
    this._lastFloorLabel = null;
    this._lastPrompt = null;
    if (this.active) {
      this._emitHudUpdate(true);
    }
  }

  isActive() {
    return this.active;
  }

  dispose() {
    this.exit();
  }

  update(dt) {
    if (!this.active) return;

    const clampedDt = Math.min(Math.max(dt || 0, 0), 0.1);
    if (clampedDt <= 0) return;

    // 1. Horizontal movement input (WASD + Arrow keys)
    const forwardInput =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const rightInput =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    const isSprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const moveSpeed = isSprinting ? SPRINT_SPEED : WALK_SPEED;

    let wishX = 0;
    let wishZ = 0;
    if (forwardInput !== 0 || rightInput !== 0) {
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      // Forward on XZ = (-sinY, -cosY), Right on XZ = (cosY, -sinY)
      wishX = -sinY * forwardInput + cosY * rightInput;
      wishZ = -cosY * forwardInput - sinY * rightInput;
      const len = Math.hypot(wishX, wishZ);
      if (len > 1e-5) {
        wishX = (wishX / len) * moveSpeed;
        wishZ = (wishZ / len) * moveSpeed;
      }
    }

    const moveBlend = 1 - Math.exp(-MOVE_ACCEL * clampedDt);
    this.velocity.x += (wishX - this.velocity.x) * moveBlend;
    this.velocity.z += (wishZ - this.velocity.z) * moveBlend;

    if (Math.abs(this.velocity.x) < 1e-4) this.velocity.x = 0;
    if (Math.abs(this.velocity.z) < 1e-4) this.velocity.z = 0;

    // Advance horizontal position
    const prevX = this.position.x;
    const prevZ = this.position.z;
    this.position.x += this.velocity.x * clampedDt;
    this.position.z += this.velocity.z * clampedDt;

    // 2. Wall collision sliding
    this._resolveCollisions();

    // Keep within outer world sky dome bounds
    const distFromOrigin = Math.hypot(this.position.x, this.position.z);
    if (distFromOrigin > WORLD_BOUND_RADIUS) {
      const scale = WORLD_BOUND_RADIUS / distFromOrigin;
      this.position.x *= scale;
      this.position.z *= scale;
    }

    // 3. Smooth floor & stair climbing + gentle jump gravity
    let targetFloorY = 0;
    if (this.buildingRef?.getFloorHeightAt) {
      const queried = this.buildingRef.getFloorHeightAt(
        this.position.x,
        this.position.z,
        this.position.y
      );
      if (typeof queried === 'number' && Number.isFinite(queried)) {
        targetFloorY = queried;
      }
    }

    if (this.isGrounded) {
      if (targetFloorY < this.position.y - STEP_DOWN_SNAP_LIMIT) {
        // Stepped off a higher ledge/balcony: let gravity pull player down naturally
        this.isGrounded = false;
        this.vy = 0;
      } else {
        const floorAlpha = 1 - Math.exp(-FLOOR_LERP_RATE * clampedDt);
        this.position.y += (targetFloorY - this.position.y) * floorAlpha;
        if (Math.abs(targetFloorY - this.position.y) < 0.001) {
          this.position.y = targetFloorY;
        }
        this.vy = 0;
      }
    }

    if (!this.isGrounded) {
      this.vy += GRAVITY * clampedDt;
      this.position.y += this.vy * clampedDt;
      if (this.position.y <= targetFloorY) {
        this.position.y = targetFloorY;
        this.vy = 0;
        this.isGrounded = true;
      }
    }

    // 4. Subtle head-bob when moving horizontally on the ground/floor
    const actualHorizSpeed = Math.hypot(this.position.x - prevX, this.position.z - prevZ) / clampedDt;
    let targetBob = 0;
    if (this.isGrounded && actualHorizSpeed > 0.18) {
      const speedNorm = Math.min(actualHorizSpeed / WALK_SPEED, 1.45);
      const bobFreq = isSprinting ? HEAD_BOB_FREQ_SPRINT : HEAD_BOB_FREQ_WALK;
      this.bobPhase += clampedDt * bobFreq;
      targetBob = Math.sin(this.bobPhase) * HEAD_BOB_AMPLITUDE * Math.min(speedNorm, 1.0);
    } else {
      // Gently reset phase near zero when idle
      this.bobPhase = 0;
    }
    const bobBlend = 1 - Math.exp(-12 * clampedDt);
    this.bobOffset += (targetBob - this.bobOffset) * bobBlend;
    if (Math.abs(this.bobOffset) < 1e-4 && targetBob === 0) {
      this.bobOffset = 0;
    }

    // 5. Auto-door proximity update
    if (this.buildingRef?.updateDoor) {
      this._playerFootVec.copy(this.position);
      this.buildingRef.updateDoor(clampedDt, this._playerFootVec);
    }

    // 6. Apply camera transform
    this._applyCameraTransform();

    // 7. Emit HUD telemetry if changed
    this._emitHudUpdate(false);
  }

  _resolveCollisions() {
    const colliders = this.buildingRef?.colliders;
    if (!Array.isArray(colliders) || colliders.length === 0) return;

    const feetY = this.position.y;
    const bodyMinY = feetY + PLAYER_BODY_MIN_OFFSET;
    const bodyMaxY = feetY + PLAYER_BODY_MAX_OFFSET;
    const doorOpenAmount =
      this.buildingRef?.doorState?.open ??
      (this.buildingRef?.doorState?.isOpen ? 1 : 0);

    // Two solver passes ensure clean resolution in 90-degree wall corners
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < colliders.length; i++) {
        const col = colliders[i];
        if (!col) continue;

        // Skip door collider when door is open > 50%
        if (col.isDoor && doorOpenAmount > 0.5) continue;

        const box = extractBox(col);
        if (!box) continue;

        // Filter by vertical overlap with player body [feetY + 0.35, feetY + 1.65]
        if (box.maxY <= bodyMinY || box.minY >= bodyMaxY) continue;

        const px = this.position.x;
        const pz = this.position.z;

        // Closest point on AABB footprint to player cylinder center
        const closestX = Math.max(box.minX, Math.min(px, box.maxX));
        const closestZ = Math.max(box.minZ, Math.min(pz, box.maxZ));

        const dx = px - closestX;
        const dz = pz - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq >= PLAYER_RADIUS * PLAYER_RADIUS) continue;

        if (distSq > 1e-8) {
          // Player center is outside the box: push along minimum penetration / corner normal
          const dist = Math.sqrt(distSq);
          const overlap = PLAYER_RADIUS - dist;
          if (Math.abs(dx) < 1e-6) {
            this.position.z += Math.sign(dz) * overlap;
          } else if (Math.abs(dz) < 1e-6) {
            this.position.x += Math.sign(dx) * overlap;
          } else {
            // Smooth corner slide around doorway jambs and pillar edges
            this.position.x += (dx / dist) * overlap;
            this.position.z += (dz / dist) * overlap;
          }
        } else {
          // Player center penetrated inside the AABB: push out along minimum penetration axis (X or Z)
          const penLeft = px - box.minX;
          const penRight = box.maxX - px;
          const penBack = pz - box.minZ;
          const penFront = box.maxZ - pz;

          const minPen = Math.min(penLeft, penRight, penBack, penFront);
          if (minPen === penLeft) {
            this.position.x = box.minX - PLAYER_RADIUS;
          } else if (minPen === penRight) {
            this.position.x = box.maxX + PLAYER_RADIUS;
          } else if (minPen === penBack) {
            this.position.z = box.minZ - PLAYER_RADIUS;
          } else {
            this.position.z = box.maxZ + PLAYER_RADIUS;
          }
        }
      }
    }
  }

  _applyCameraTransform() {
    if (!this.camera) return;
    this.camera.position.set(
      this.position.x,
      this.position.y + EYE_HEIGHT + this.bobOffset,
      this.position.z
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
  }

  _computeFloorLabel() {
    const b = this.buildingRef;
    if (!b) return 'Exterior Grounds';

    if (typeof b.getFloorLabel === 'function') {
      const custom = b.getFloorLabel(this.position.x, this.position.z, this.position.y);
      if (custom) return custom;
    }

    const bounds = extractBox(b.bounds);
    if (bounds) {
      const margin = 0.25;
      const inside =
        this.position.x >= bounds.minX - margin &&
        this.position.x <= bounds.maxX + margin &&
        this.position.z >= bounds.minZ - margin &&
        this.position.z <= bounds.maxZ + margin;
      if (!inside) return 'Exterior Grounds';
    } else if (this.position.y < 0.05) {
      return 'Exterior Grounds';
    }

    const floorHeight = typeof b.floorHeight === 'number' && b.floorHeight > 1 ? b.floorHeight : 3.2;
    const feetY = this.position.y;

    if (feetY < floorHeight * 0.55) {
      return 'Floor 1 — Ground Level';
    }
    const floorIndex = Math.floor((feetY + floorHeight * 0.45) / floorHeight) + 1;
    if (floorIndex === 2) {
      return 'Floor 2 — Upper Loft';
    }
    if (floorIndex === 3) {
      return 'Floor 3 — Penthouse Gallery';
    }
    return `Floor ${floorIndex} — Upper Level`;
  }

  _computePrompt() {
    const b = this.buildingRef;
    if (!b) return '';

    let doorPos = null;
    if (b.doorPivot) {
      if (typeof b.doorPivot.getWorldPosition === 'function') {
        b.doorPivot.getWorldPosition(this._doorWorldPos);
        doorPos = this._doorWorldPos;
      } else if (b.doorPivot.position) {
        doorPos = b.doorPivot.position;
      }
    } else if (b.doorPosition) {
      doorPos = b.doorPosition;
    }

    if (!doorPos) return '';

    const dx = this.position.x - doorPos.x;
    const dz = this.position.z - doorPos.z;
    const dy = Math.abs(this.position.y - (doorPos.y ?? 0));
    const horizDist = Math.hypot(dx, dz);

    if (horizDist <= DOOR_PROMPT_RADIUS && dy <= 2.2) {
      const isOpen = (b.doorState?.open ?? 0) > 0.5 || Boolean(b.doorState?.isOpen);
      return isOpen ? 'Press E to close door' : 'Press E to open door';
    }

    return '';
  }

  _emitHudUpdate(force = false) {
    if (!this.onHudUpdate) return;
    const floorLabel = this._computeFloorLabel();
    const prompt = this._computePrompt();

    if (force || floorLabel !== this._lastFloorLabel || prompt !== this._lastPrompt) {
      this._lastFloorLabel = floorLabel;
      this._lastPrompt = prompt;
      this.onHudUpdate({ floorLabel, prompt });
    }
  }

  _requestPointerLock() {
    if (!this.domElement || typeof this.domElement.requestPointerLock !== 'function') return;
    try {
      const result = this.domElement.requestPointerLock();
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          // Silently fall back to click-and-drag look when pointer lock is unavailable
        });
      }
    } catch {
      // Silently fall back to click-and-drag look
    }
  }

  _handleKeyDown(e) {
    if (!this.active) return;
    if (isEditableElement(e.target)) return;

    const code = e.code;

    // Exit walk mode on F
    if (code === 'KeyF' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      this.exit();
      return;
    }

    // Interact with door on E
    if (code === 'KeyE' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (this.buildingRef?.toggleDoor) {
        this.buildingRef.toggleDoor();
        this._emitHudUpdate(true);
      }
      return;
    }

    // Gentle Space jump
    if (code === 'Space') {
      e.preventDefault();
      if (!e.repeat && this.isGrounded) {
        this.vy = JUMP_VELOCITY;
        this.isGrounded = false;
      }
      this.keys.add(code);
      return;
    }

    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    this.keys.add(code);
  }

  _handleKeyUp(e) {
    this.keys.delete(e.code);
  }

  _handleMouseDown(e) {
    if (!this.active) return;
    if (e.button !== 0) return;
    if (this.domElement && e.target !== this.domElement) return;

    this.isDragging = true;
    this.dragDistance = 0;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    if (this.domElement && !this.isPointerLocked) {
      this.domElement.style.cursor = 'grabbing';
    }
  }

  _handleMouseMove(e) {
    if (!this.active) return;

    if (this.domElement && document.pointerLockElement === this.domElement) {
      const mx = e.movementX || 0;
      const my = e.movementY || 0;
      // Guard against occasional single-frame pointer-lock warp spikes
      if (Math.abs(mx) > 220 || Math.abs(my) > 220) return;
      this.yaw -= mx * LOOK_SENSITIVITY_LOCKED;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - my * LOOK_SENSITIVITY_LOCKED,
        -MAX_PITCH,
        MAX_PITCH
      );
      return;
    }

    if (this.isDragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.dragDistance += Math.abs(dx) + Math.abs(dy);

      this.yaw -= dx * LOOK_SENSITIVITY_DRAG;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - dy * LOOK_SENSITIVITY_DRAG,
        -MAX_PITCH,
        MAX_PITCH
      );
    }
  }

  _handleMouseUp(e) {
    if (!this.active) return;
    if (e.button !== 0) return;

    const wasClick = this.isDragging && this.dragDistance < 5;
    this.isDragging = false;

    if (this.domElement && !this.isPointerLocked) {
      this.domElement.style.cursor = 'grab';
    }

    // A crisp click on the canvas engages Pointer Lock; dragging rotates smoothly without fighting lock
    if (wasClick && this.domElement && document.pointerLockElement !== this.domElement) {
      this._requestPointerLock();
    }
  }

  _handlePointerLockChange() {
    this.isPointerLocked = Boolean(
      this.domElement && document.pointerLockElement === this.domElement
    );
    if (this.isPointerLocked) {
      this.isDragging = false;
      if (this.domElement) this.domElement.style.cursor = 'none';
    } else if (this.active && this.domElement) {
      this.domElement.style.cursor = 'grab';
    }
  }

  _handleWindowBlur() {
    this.keys.clear();
    this.isDragging = false;
  }

  _attachListeners() {
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('blur', this._onWindowBlur);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    if (this.domElement) {
      this.domElement.addEventListener('mousedown', this._onMouseDown);
      this.domElement.style.cursor = 'grab';
    }
  }

  _detachListeners() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('blur', this._onWindowBlur);
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    if (this.domElement) {
      this.domElement.removeEventListener('mousedown', this._onMouseDown);
    }
  }
}
