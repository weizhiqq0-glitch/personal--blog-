// Compatibility boundary for pinned l2d-widget 0.1.2 / its Cubism 2 engine.
// Motions/parameters are public; render pause and gentle pointer controls are not.
// Keep internal access here, feature-check it, and verify with the real model.
export function catRuntime(l2d) {
  const engine = l2d?._state?.l2d2Model;
  if (!engine?.startDraw || !engine?.draw || !engine?.dragMgr?.setPoint || !engine?.live2DMgr?.getModel()) {
    throw new Error('当前看板猫组件不支持安全暂停，请收起后重试。');
  }
  const canvas = l2d.getCanvas();
  // Replace library-wide mouse following and scroll-blocking touch handlers.
  for (const type of ['click','contextmenu']) canvas.removeEventListener(type,engine._boundMouseEvent,false);
  for (const type of ['mousemove','mouseout']) document.removeEventListener(type,engine._boundMouseEvent,false);
  for (const type of ['touchstart','touchend','touchmove']) canvas.removeEventListener(type,engine._boundTouchEvent,false);
  return {
    pause() {
      cancelAnimationFrame(engine._drawFrameId);
      engine._drawFrameId = null; engine.isDrawStart = false;
    },
    resume() { engine.startDraw(); },
    look(x = 0, y = 0) { engine.dragMgr.setPoint(Math.max(-.22, Math.min(.22, x)), Math.max(-.16, Math.min(.16, y))); },
    resting(value) {
      l2d.setParams(value ? { PARAM_EYE_L_OPEN: 0, PARAM_EYE_R_OPEN: 0 } : {});
      engine.draw(); // A single static redraw, no extra animation loop.
    },
  };
}
