/**
 * 下から出るシートを、指で下へ払って閉じる(2026-12-02)。
 * 参考は Emil Kowalski の Vaul(X @e1genqq「UI/UX design studio in 100% free 21 repos」の 14)。
 * パッケージは入れず(Motion も使わず)、触り心地だけを src/components/ui/Sheet.tsx に足した — このシートには iPhone のキーボード対策
 * (打っている欄を隠さない・ずれた位置を戻す)が詰まっていて、置き換えるとそれを失うため。
 *
 * 決め方は Vaul と同じ考え方: 速く払ったら(距離が短くても)閉じる、ゆっくりなら高さの 1/4 を超えたら閉じる。
 */

/** これより速く下へ払ったら閉じる(px/ms)。Vaul の既定 0.4 に合わせた。 */
export const SHEET_CLOSE_VELOCITY = 0.4;
/** ゆっくり下げた時は、シートの高さのこの割合を超えたら閉じる。 */
export const SHEET_CLOSE_RATIO = 0.25;
/** 上へ引っぱった時は、この程度だけ動いて止まる(ゴムのような抵抗)。 */
export const SHEET_OVERPULL_PX = 24;

/** 指の動いた量(下が正)を、シートを動かす量に直す。上へ引いた分は小さく(ゴムの抵抗)。 */
export function sheetDragOffset(deltaY: number): number {
  if (deltaY >= 0) return deltaY;
  // 上向きは最大 SHEET_OVERPULL_PX まで、だんだん重くなる。
  return -SHEET_OVERPULL_PX * (1 - Math.exp(deltaY / (SHEET_OVERPULL_PX * 2)));
}

/** 指を離した時に閉じるか。distance は下へ動いた距離(px)、durationMs は触れてから離すまで、height はシートの高さ。 */
export function shouldCloseSheet(distance: number, durationMs: number, height: number): boolean {
  if (distance <= 0) return false;
  const velocity = distance / Math.max(1, durationMs);
  // 速い払いでも、ほんの数 px の揺れでは閉じない(押し間違いを閉じる操作にしない)。
  if (velocity >= SHEET_CLOSE_VELOCITY && distance >= 24) return true;
  return distance >= Math.max(1, height) * SHEET_CLOSE_RATIO;
}

/**
 * ばねの1歩(React Spring と同じ考え方の、減衰するばね)。Motion を使うと最初に読む本体が約225KB増えた
 * (2026-12-02 に vite の出力で確認)ので、シートの戻りはこの小さな計算で動かす。
 */
export interface SpringState {
  value: number;
  velocity: number;
}
export function stepSpring(state: SpringState, target: number, dtMs: number, stiffness = 520, damping = 32): SpringState {
  const dt = Math.min(dtMs, 32) / 1000;
  const force = -stiffness * (state.value - target) - damping * state.velocity;
  const velocity = state.velocity + force * dt;
  return { value: state.value + velocity * dt, velocity };
}
export function springSettled(state: SpringState, target: number): boolean {
  return Math.abs(state.value - target) < 0.5 && Math.abs(state.velocity) < 5;
}

/** 値を target まで動かす。ease を渡すと時間で(閉じる時)、渡さないとばねで(戻る時)。終わると解決する。 */
export function animateValue(
  from: number,
  target: number,
  onUpdate: (value: number) => void,
  ease?: { durationMs: number },
): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now();
    let last = start;
    let state: SpringState = { value: from, velocity: 0 };
    const tick = (now: number) => {
      if (ease) {
        const t = Math.min(1, (now - start) / ease.durationMs);
        // iOS のシートに近い、最後に減速する曲線(cubic-bezier(.32,.72,0,1) に近い形)。
        const eased = 1 - Math.pow(1 - t, 3);
        onUpdate(from + (target - from) * eased);
        if (t < 1) requestAnimationFrame(tick);
        else resolve();
        return;
      }
      state = stepSpring(state, target, now - last);
      last = now;
      if (springSettled(state, target)) {
        onUpdate(target);
        resolve();
        return;
      }
      onUpdate(state.value);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
