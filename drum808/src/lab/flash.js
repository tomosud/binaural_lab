// binaural_lab: 発音に合わせて要素を光らせる（音が耳に届く時刻に合わせる）
import React from "react";
import { subscribeTriggers, audibleAt } from "lab/output";

// ref を付けた要素を、楽器 id が鳴るたびに光らせる。keyframes は Web Animations の形式
export function useTriggerFlash(id, keyframes, duration = 260) {
  const ref = React.useRef(null);
  React.useEffect(
    () =>
      subscribeTriggers((hitId, time, gain, out) => {
        if (hitId !== id || !ref.current || !ref.current.animate) return;
        const delay = Math.max(0, audibleAt(out, time) - performance.now());
        ref.current.animate(keyframes(gain), { duration, delay, easing: "ease-out" });
      }),
    [id]
  );
  return ref;
}
