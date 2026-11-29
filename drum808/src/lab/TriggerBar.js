// binaural_lab: 808 の楽器名の下に付ける色の帯。その楽器が鳴ると光る（空間図・一覧と同じ色）
import React from "react";
import { INSTRUMENT_BY_ID } from "lab/instruments";
import { useTriggerFlash } from "lab/flash";

const TriggerBar = ({ id }) => {
  const inst = INSTRUMENT_BY_ID[id];
  const ref = useTriggerFlash(id, gain => [
    { opacity: 1, boxShadow: `0 0 ${8 + 10 * gain}px ${inst.color}`, transform: "scaleY(1.8)" },
    { opacity: 0.45, boxShadow: "0 0 0 transparent", transform: "scaleY(1)" }
  ]);
  if (!inst) return null;
  return <div ref={ref} className="lab-trigger-bar" style={{ background: inst.color }} title={inst.names.join(" / ")} />;
};

export default TriggerBar;
