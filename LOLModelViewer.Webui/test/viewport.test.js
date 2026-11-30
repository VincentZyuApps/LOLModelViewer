import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { configureViewportMouse, previewPanels, Viewport, ViewportOrbitControls } from '../src/viewport.js';

test('左键和 Shift + 中键平移，中键旋转，滚轮缩放', () => {
  const camera = new PerspectiveCamera(37, 1);
  camera.position.set(0, 0, 5);
  const canvas = Object.assign(new EventTarget(), {
    style: {}, clientHeight: 400, setPointerCapture() {}, releasePointerCapture() {},
    ownerDocument: new EventTarget(),
  });
  const controls = new ViewportOrbitControls(camera, canvas);
  configureViewportMouse(controls, canvas);

  const fire = (type, fields, target = canvas) =>
    target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), fields));
  const drag = (button, shiftKey = false) => {
    const fields = { pointerId: 1, pointerType: 'mouse', button, shiftKey, clientY: 100 };
    fire('pointerdown', { ...fields, clientX: 100 });
    fire('pointermove', { ...fields, clientX: 160 }, canvas.ownerDocument);
    fire('pointerup', { ...fields, clientX: 160 }, canvas.ownerDocument);
  };

  const start = camera.position.clone();
  drag(2);
  assert.ok(camera.position.equals(start));
  drag(1);
  assert.ok(camera.position.distanceTo(start) > 0.1);
  assert.equal(controls.target.length(), 0);
  const direction = camera.position.clone().sub(controls.target);
  controls.invertHorizontal = controls.invertVertical = true;
  drag(0);
  assert.ok(controls.target.length() > 0.1);
  assert.ok(camera.position.clone().sub(controls.target).distanceTo(direction) < 1e-8);
  const target = controls.target.clone();
  drag(1, true);
  assert.ok(controls.target.distanceTo(target) > 0.1);
  assert.ok(camera.position.clone().sub(controls.target).distanceTo(direction) < 1e-8);
  const distance = controls.getDistance();
  fire('wheel', { deltaY: -120, deltaMode: 0, ctrlKey: false });
  assert.ok(controls.getDistance() < distance);
  assert.equal(fire('mousedown', { button: 1 }), false);
});

test('水平和垂直翻转独立反转连续中键拖动的旋转方向', () => {
  function orbit(horizontal, vertical) {
    const camera = new PerspectiveCamera(37, 1);
    camera.position.set(0, 0, 5);
    const canvas = Object.assign(new EventTarget(), {
      style: {}, clientHeight: 400, setPointerCapture() {}, releasePointerCapture() {},
      ownerDocument: new EventTarget(),
    });
    const controls = new ViewportOrbitControls(camera, canvas);
    configureViewportMouse(controls, canvas);
    controls.invertHorizontal = horizontal;
    controls.invertVertical = vertical;
    const event = (type, clientX, clientY) => Object.assign(new Event(type), {
      pointerId: 1, pointerType: 'mouse', button: 1, clientX, clientY,
    });
    canvas.dispatchEvent(event('pointerdown', 100, 100));
    canvas.ownerDocument.dispatchEvent(event('pointermove', 130, 115));
    canvas.ownerDocument.dispatchEvent(event('pointermove', 160, 130));
    canvas.ownerDocument.dispatchEvent(event('pointerup', 160, 130));
    return [controls.getAzimuthalAngle(), controls.getPolarAngle() - Math.PI / 2];
  }

  const [x, y] = orbit(false, false);
  assert.ok(Math.abs(x) > 0.1 && Math.abs(y) > 0.1);
  for (const [horizontal, vertical] of [[true, false], [false, true], [true, true]]) {
    const [a, b] = orbit(horizontal, vertical);
    assert.ok(Math.abs(a - (horizontal ? -x : x)) < 1e-8);
    assert.ok(Math.abs(b - (vertical ? -y : y)) < 1e-8);
  }
});

test('方向箭头只在启用且模型已加载时显示', () => {
  const view = Object.assign(Object.create(Viewport.prototype), { directionArrows: {}, element: { dataset: {} } });
  view.setOption('arrows', true);
  assert.equal(view.directionArrows.visible, false);
  view.mesh = {};
  view.setOption('arrows', true);
  assert.equal(view.directionArrows.visible, true);
  view.setOption('arrows', false);
  assert.equal(view.directionArrows.visible, false);
});

test('三栏左右和上下都按白模、贴图、线框顺序铺满画布', () => {
  const compact = (mode) => previewPanels(10, 8, mode).map(({ x, y, width, height, mode }) => [mode, x, y, width, height]);
  assert.deepEqual(compact('triple-x'), [['white', 0, 0, 3, 8], ['color', 3, 0, 3, 8], ['wire', 6, 0, 4, 8]]);
  assert.deepEqual(compact('triple-y'), [['white', 0, 6, 10, 2], ['color', 0, 3, 10, 3], ['wire', 0, 0, 10, 3]]);
  assert.deepEqual(compact('white'), [['white', 0, 0, 10, 8]]);
  assert.equal(previewPanels(1, 8, 'triple-x').length, 1);
});

test('三栏共用相机，每帧只更新一次交互，回到单栏时恢复全画布', () => {
  const view = Object.create(Viewport.prototype);
  const frames = [];
  let updates = 0, scissorTest, viewport, scissor;
  Object.assign(view, {
    width: 90, height: 60, element: { dataset: {} },
    camera: { updateProjectionMatrix() {} }, controls: { update() { updates++; } },
    mesh: {}, materials: { white: 'white', color: 'color', wire: 'wire' },
    renderer: {
      setViewport(...rect) { viewport = rect; },
      setScissor(...rect) { scissor = rect; },
      setScissorTest(value) { scissorTest = value; },
      render(_, camera) {
        assert.equal(camera, view.camera);
        frames.push({ material: view.mesh.material, viewport, scissor: scissorTest ? scissor : null, aspect: camera.aspect, zoom: camera.zoom });
      },
    },
  });
  view.setMode('triple-x');
  view.render();
  assert.equal(updates, 1);
  assert.equal(view.controls.zoomToCursor, false);
  assert.deepEqual(frames.map((frame) => frame.material), ['white', 'color', 'wire']);
  assert.ok(frames.every(({ viewport, scissor, aspect, zoom }) => viewport.join() === scissor.join() && aspect === 0.5 && zoom === 0.5));
  view.setMode('color');
  view.render();
  assert.equal(view.controls.zoomToCursor, true);
  assert.deepEqual(frames.at(-1), { material: 'color', viewport: [0, 0, 90, 60], scissor: null, aspect: 1.5, zoom: 1 });
});
