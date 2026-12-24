// 全局「双击 Ctrl」手势监听（仅 Windows，供边缘吸附折叠态唤出窗口使用）：
// - 惰性初始化 koffi 直调 user32.GetAsyncKeyState（无回调、无需消息泵、不受 UIPI 限制、不拦截按键），
//   初始化失败时 fail-soft（api 缓存 null），与 ntProcessController.cjs / desktopLayer.cjs 同款模式；
// - 仅在 setActive(true) 期间以 20ms 轮询，只接受「无其它按键参与的两次独立短按 Ctrl」，
//   过滤 Ctrl+C/V 等组合键、长按 Ctrl 与间隔过长的点击；
// - 不含窗口/吸附业务逻辑，由调用方（mainWindow.cjs）按吸附隐藏态驱动激活与回调。
const VK_CONTROL = 0x11;
const VK_LCONTROL = 0xA2;
const VK_RCONTROL = 0xA3;
const POLL_INTERVAL_MS = 20;
const DOUBLE_TAP_WINDOW_MS = 350; // 第一次松开 → 第二次松开的最大间隔
const MIN_TAP_INTERVAL_MS = 50;   // 两次松开的最小间隔（防抖动/重复事件）
const MAX_TAP_HOLD_MS = 250;      // 单次按住上限（防长按）

let api = undefined; // undefined = 未探测，null = 不可用
function getApi() {
  if (api !== undefined) return api;
  if (process.platform !== 'win32') {
    api = null;
    return null;
  }
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const GetAsyncKeyState = user32.func('int16 __stdcall GetAsyncKeyState(int32 vKey)');
    const isKeyDown = (vk) => (GetAsyncKeyState(vk) & 0x8000) !== 0;
    // 左右 Ctrl 与 VK_CONTROL 指向同一按键，必须从「其它按键」扫描中排除
    const otherKeys = [];
    for (let vk = 0x08; vk <= 0xFE; vk += 1) {
      if (vk !== VK_CONTROL && vk !== VK_LCONTROL && vk !== VK_RCONTROL) otherKeys.push(vk);
    }
    api = { isKeyDown, hasOtherKeyDown: () => otherKeys.some(isKeyDown) };
  } catch (error) {
    console.error('[DoubleCtrlMonitor] koffi 初始化失败，双击 Ctrl 唤出不可用:', error.message);
    api = null;
  }
  return api;
}

let timer = null;
let trigger = null;
let ctrlHeld = false;
let pressDownAt = 0;
let pressDirty = false;
let firstTapReleasedAt = 0;

const resetCandidate = () => {
  ctrlHeld = false;
  pressDownAt = 0;
  pressDirty = false;
  firstTapReleasedAt = 0;
};

const stop = () => {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  resetCandidate();
};

const tick = () => {
  const native = getApi();
  if (!native) {
    stop();
    return;
  }
  const now = Date.now();
  const ctrlDown = native.isKeyDown(VK_CONTROL);
  // 无 Ctrl 按下且无首次点击候选时不扫描其它按键，空闲开销仅 1 次 GetAsyncKeyState/20ms
  const otherDown = (ctrlDown || ctrlHeld || firstTapReleasedAt > 0)
    ? native.hasOtherKeyDown()
    : false;

  if (ctrlDown && !ctrlHeld) {
    pressDownAt = now;
    pressDirty = otherDown;
  } else if (ctrlDown && (otherDown || now - pressDownAt > MAX_TAP_HOLD_MS)) {
    pressDirty = true;
  }

  if (!ctrlDown && ctrlHeld) {
    if (!pressDirty
      && firstTapReleasedAt > 0
      && now - firstTapReleasedAt >= MIN_TAP_INTERVAL_MS
      && now - firstTapReleasedAt <= DOUBLE_TAP_WINDOW_MS) {
      resetCandidate(); // 先清状态，防止回调重入
      if (trigger) trigger();
      return;
    }
    firstTapReleasedAt = (!pressDirty && now - pressDownAt <= MAX_TAP_HOLD_MS) ? now : 0;
    pressDirty = false;
    pressDownAt = 0;
  } else if (!ctrlDown && otherDown) {
    firstTapReleasedAt = 0; // 两次 Ctrl 之间敲了其它键，取消首次点击候选
  }

  if (firstTapReleasedAt > 0 && now - firstTapReleasedAt > DOUBLE_TAP_WINDOW_MS) {
    firstTapReleasedAt = 0;
  }
  ctrlHeld = ctrlDown;
};

const setActive = (active, onTrigger) => {
  if (typeof onTrigger === 'function') trigger = onTrigger;
  if (!active || !getApi()) {
    stop();
    return;
  }
  if (timer) return;
  resetCandidate();
  timer = setInterval(tick, POLL_INTERVAL_MS);
  if (timer.unref) timer.unref();
};

module.exports = { setActive, stop };
