import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewPanels, Viewport } from '../src/viewport.js';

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
