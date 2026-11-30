import { formatMessage } from './i18n.js';

// 有总数时给出 0–100 的整数百分比；没有总数时返回 null，表示不确定进度。
export function percentOf(done, total) {
  if (!(total > 0)) return null;
  const ratio = (Number(done) || 0) / total;
  return Math.max(0, Math.min(100, Math.round(ratio * 100)));
}

// 让出一帧给浏览器绘制；窗口隐藏（最小化）时 rAF 不触发，用定时器兜底。
export function yieldToPaint() {
  return new Promise((resolve) => {
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(finish); });
    const timer = setTimeout(finish, 100);
    function finish() {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      resolve();
    }
  });
}

const HOLD_MS = 150;   // 快于此耗时的工作不弹浮层，避免闪一下
const TICK_MS = 100;   // 浮层最多每秒重绘 10 次；改 DOM 会触发原生壳的 ui-state

// 通用加载浮层：begin 显示、step 报进度、end 收起。文案存 message 对象，切语言后 refresh 即可重绘。
export function createProgress({ overlay, title, step, bar }) {
  let current = null, visible = false, timer = 0, lastPaint = 0;

  function paint(force) {
    if (!current) return;
    const now = performance.now();
    if (!force && now - lastPaint < TICK_MS) return;
    lastPaint = now;
    title.textContent = formatMessage(current.title);
    step.textContent = current.step ? formatMessage(current.step) : '';
    const percent = percentOf(current.done, current.total);
    bar.hidden = percent == null;
    if (percent != null) { bar.max = 100; bar.value = percent; }
  }

  return {
    get busy() { return current != null; },
    begin(titleMessage, stepMessage = null) {
      current = { title: titleMessage, step: stepMessage, done: 0, total: 0 };
      if (!visible && !timer) {
        timer = setTimeout(() => { timer = 0; visible = true; overlay.hidden = false; paint(true); }, HOLD_MS);
      }
      if (visible) paint(true);
    },
    // 报进度：done / total / percent 会自动注入文案占位符（{done} {total} {percent}）。
    step(stepMessage, done, total) {
      if (!current) return;
      current.step = {
        key: stepMessage.key,
        vars: { done, total, percent: percentOf(done, total), ...stepMessage.vars },
      };
      current.done = done;
      current.total = total;
      if (visible) paint();
    },
    // 切换语言后按当前语言重绘正在显示的文案。
    refresh() { if (visible) paint(true); },
    end() {
      clearTimeout(timer);
      timer = 0;
      current = null;
      visible = false;
      overlay.hidden = true;
    },
  };
}
