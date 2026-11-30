import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LocalizedError, t } from './i18n.js';

const comparisonModes = ['white', 'color', 'wire'];
const compares = (mode) => mode === 'triple-x' || mode === 'triple-y';

export class ViewportOrbitControls extends OrbitControls {
  invertHorizontal = false;
  invertVertical = false;

  _handleMouseMoveRotate(event) {
    const { clientX, clientY } = event;
    if (!this.invertHorizontal && !this.invertVertical) return super._handleMouseMoveRotate(event);
    // 镜像这一帧的位移，不改下一帧用于计算位移的真实鼠标坐标。
    super._handleMouseMoveRotate({
      clientX: this.invertHorizontal ? 2 * this._rotateStart.x - clientX : clientX,
      clientY: this.invertVertical ? 2 * this._rotateStart.y - clientY : clientY,
    });
    this._rotateStart.set(clientX, clientY);
  }
}

function createDirectionArrows() {
  const group = new T.Group();
  for (const [direction, color] of [
    [[1, 0, 0], 0xe44a4a], [[0, 1, 0], 0x43b754], [[0, 0, 1], 0x4287de],
  ]) {
    const arrow = new T.ArrowHelper(new T.Vector3(...direction), new T.Vector3(), 1.25, color, 0.24, 0.14);
    for (const part of [arrow.line, arrow.cone]) {
      part.material.depthTest = false;
      part.material.depthWrite = false;
      part.renderOrder = 1;
    }
    group.add(arrow);
  }
  group.visible = false;
  return group;
}

export function configureViewportMouse(controls, canvas) {
  controls.mouseButtons = { LEFT: T.MOUSE.PAN, MIDDLE: T.MOUSE.ROTATE, RIGHT: null };
  const preventAutoScroll = (event) => {
    if (event.button === 1) event.preventDefault();
  };
  canvas.addEventListener('mousedown', preventAutoScroll);
  canvas.addEventListener('auxclick', preventAutoScroll);
}

export function previewPanels(width, height, mode) {
  if (!compares(mode)) return [{ x: 0, y: 0, width, height, mode }];
  const horizontal = mode === 'triple-x';
  const span = horizontal ? width : height;
  return comparisonModes.map((style, i) => {
    const start = Math.floor(span * i / 3), end = Math.floor(span * (i + 1) / 3);
    return horizontal ? { x: start, y: 0, width: end - start, height, mode: style }
      : { x: 0, y: height - end, width, height: end - start, mode: style };
  }).filter((panel) => panel.width > 0 && panel.height > 0);
}

export class Viewport {
  constructor(element) {
    this.element = element;
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(37, 1, 0.01, 10000);
    this.camera.position.set(3, 2, 4);
    this.renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.domElement.setAttribute('aria-label', t('web.canvasAria'));
    element.append(this.renderer.domElement);
    this.controls = new ViewportOrbitControls(this.camera, this.renderer.domElement);
    configureViewportMouse(this.controls, this.renderer.domElement);
    this.controls.zoomToCursor = true;
    this.controls.enableDamping = true;
    this.scene.add(new T.HemisphereLight(0xffffff, 0x8e9aaf, 2.1));
    const light = new T.DirectionalLight(0xffffff, 2.4);
    light.position.set(4, 7, 5);
    this.scene.add(light);
    this.directionArrows = createDirectionArrows();
    this.showArrows = false;
    this.scene.add(this.directionArrows);
    this.mode = 'color';
    this.panels = [];
    new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = element;
      this.width = width;
      this.height = height;
      if (width && height) this.renderer.setSize(width, height, false);
      this.updatePanels();
    }).observe(element);
    this.renderer.setAnimationLoop(() => this.render());
  }

  updatePanels() {
    this.panels = this.width && this.height ? previewPanels(this.width, this.height, this.mode) : [];
    if (this.panels.length) this.project(this.panels[0]);
  }

  refreshLabel() {
    this.renderer.domElement.setAttribute('aria-label', t('web.canvasAria'));
  }

  project(panel) {
    const aspect = panel.width / panel.height;
    // 窄栏以横向视角取景，宽栏以纵向视角取景，切换布局时无需移动相机。
    const zoom = Math.min(1, aspect);
    if (this.camera.aspect === aspect && this.camera.zoom === zoom) return;
    this.camera.aspect = aspect;
    this.camera.zoom = zoom;
    this.camera.updateProjectionMatrix();
  }

  render() {
    if (!this.panels.length) return;
    const { renderer, mesh } = this;
    this.controls.update();
    renderer.setScissorTest(compares(this.mode));
    for (const panel of this.panels) {
      const { x, y, width, height, mode } = panel;
      this.project(panel);
      renderer.setViewport(x, y, width, height);
      if (compares(this.mode)) renderer.setScissor(x, y, width, height);
      if (mesh) mesh.material = this.materials[mode];
      renderer.render(this.scene, this.camera);
    }
    renderer.setScissorTest(false);
    this.project(this.panels[0]);
  }

  clear() {
    delete this.element.dataset.loaded;
    this.directionArrows.visible = false;
    if (!this.mesh) return;
    this.scene.remove(this.mesh, this.grid);
    this.mesh.geometry.dispose();
    this.grid.geometry.dispose();
    this.grid.material.dispose();
    for (const m of [...this.colors, this.white, this.wire]) m.dispose();
    for (const map of this.maps) map?.dispose();
    this.mesh = null;
  }

  setTheme(dark) {
    this.dark = dark;
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      this.grid.material.dispose();
      this.addGrid();
    }
  }

  addGrid() {
    const grid = new T.GridHelper(this.span * 2.5, 20, this.dark ? 0x526482 : 0x9baac0, this.dark ? 0x2b3d59 : 0xc7d1df);
    grid.position.y = this.floor;
    this.grid = grid;
    this.scene.add(grid);
  }

  setModel(model, textures) {
    this.clear();
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.BufferAttribute(model.position, 3));
    geometry.setAttribute('normal', new T.BufferAttribute(model.normal, 3));
    geometry.setAttribute('uv', new T.BufferAttribute(model.uv, 2));
    geometry.setIndex(new T.BufferAttribute(model.indices, 1));
    const box = new T.Box3(), point = new T.Vector3();
    const visible = model.parts.filter((p) => !p.hidden && p.indexCount > 0);
    if (!visible.length) { geometry.dispose(); throw new LocalizedError('web.noVisibleSubmesh'); }
    for (const [i, part] of visible.entries()) {
      geometry.addGroup(part.indexStart, part.indexCount, i);
      for (let j = part.indexStart; j < part.indexStart + part.indexCount; j++) {
        point.fromArray(model.position, model.indices[j] * 3);
        box.expandByPoint(point);
      }
    }
    this.maps = textures.map((t) => {
      if (!t) return null;
      const map = new T.DataTexture(t.rgba, t.width, t.height);
      map.colorSpace = T.SRGBColorSpace;
      // Riot mesh UV and TEX/DDS rows both start at the top; do not flip only one of them.
      map.flipY = false;
      map.generateMipmaps = true;
      map.minFilter = T.LinearMipmapLinearFilter;
      map.magFilter = T.LinearFilter;
      map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      map.needsUpdate = true;
      return map;
    });
    this.colors = visible.map((part) => {
      const map = this.maps[part.texture];
      // Alpha channels in Riot diffuses often hold mask/remap data, not opacity;
      // render the texture pane fully opaque so such models stay intact.
      return map ? new T.MeshBasicMaterial({ map, side: T.DoubleSide, toneMapped: false })
        : new T.MeshStandardMaterial({ color: 0xb4becd, roughness: 0.88, side: T.DoubleSide });
    });
    this.white = new T.MeshStandardMaterial({ color: 0xdfe6ef, roughness: 0.85, side: T.DoubleSide });
    this.wire = new T.MeshBasicMaterial({ color: 0x2d779c, wireframe: true, side: T.DoubleSide });
    this.materials = { color: this.colors, white: this.colors.map(() => this.white), wire: this.colors.map(() => this.wire) };
    this.mesh = new T.Mesh(geometry, this.colors);
    this.mesh.position.copy(box.getCenter(new T.Vector3())).multiplyScalar(-1);
    this.scene.add(this.mesh);
    this.span = Math.max(0.05, ...box.getSize(new T.Vector3()).toArray());
    this.radius = Math.max(0.025, box.getBoundingSphere(new T.Sphere()).radius);
    this.directionArrows.scale.setScalar(this.radius);
    this.directionArrows.visible = this.showArrows;
    this.floor = box.min.y + this.mesh.position.y - this.span * 0.012;
    this.addGrid();
    this.element.dataset.loaded = 'true';
    this.reset();
    return visible.reduce((n, p) => n + p.indexCount / 3, 0);
  }

  setMode(mode) {
    this.mode = mode;
    this.element.dataset.layout = mode;
    this.controls.zoomToCursor = !compares(mode);
    this.updatePanels();
  }

  setOption(option, enabled) {
    if (option === 'arrows') {
      this.showArrows = enabled;
      this.directionArrows.visible = enabled && !!this.mesh;
    } else if (option === 'invertHorizontal') {
      this.controls.invertHorizontal = enabled;
    } else if (option === 'invertVertical') {
      this.controls.invertVertical = enabled;
    }
  }

  reset() {
    if (!this.mesh) return;
    const fov = T.MathUtils.degToRad(this.camera.fov / 2);
    const distance = this.radius / Math.sin(fov) * 1.06;
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = this.radius * 0.09;
    this.controls.maxDistance = distance * 8;
    this.camera.near = this.radius * 0.003;
    this.camera.far = distance * 20;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0.43, 0.21, 1).normalize().multiplyScalar(distance);
    this.controls.update();
  }
}
