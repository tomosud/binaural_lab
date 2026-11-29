// binaural_lab: 「いま画面に出ているパターン」の情報（一覧・ステップボタンの点・状態バーで共通に使う）
import { createSelector } from "reselect";

import {
  MODE_PATTERN_CLEAR,
  MODE_FIRST_PART,
  MODE_SECOND_PART,
  MODE_MANUAL_PLAY,
  A_VARIATION,
  BOTH_VARIATIONS,
  FIRST_PART
} from "store-constants";
import { stepKey, patternLengthKey } from "helpers";

import patternSelector from "selectors/pattern";
import currentPartSelector from "selectors/currentPartDisplay";
import basicVariationSelector from "selectors/variation";
import {
  getPlaying,
  getSelectedMode,
  getCurrentStep,
  getCurrentPattern,
  getSelectedInstrumentTrack,
  getPatternLengths,
  getSteps,
  getIntroFillVariationPosition
} from "selectors/common";

export const isEditMode = mode => mode === MODE_FIRST_PART || mode === MODE_SECOND_PART;

// 表示・編集の対象: { pattern, part, variation, length, mode, playing, currentStep, showPlayhead, selectedInstrument }
export const viewSelector = createSelector(
  [
    patternSelector,
    currentPartSelector,
    basicVariationSelector,
    getIntroFillVariationPosition,
    getPatternLengths,
    getSelectedMode,
    getPlaying,
    getCurrentStep,
    getCurrentPattern,
    getSelectedInstrumentTrack
  ],
  (pattern, part, variation, ifVariation, lengths, mode, playing, currentStep, currentPattern, selectedInstrument) => {
    let v = variation;
    if (pattern >= 12) v = ifVariation;
    if (v == null || v === BOTH_VARIATIONS) v = A_VARIATION;
    const p = part || FIRST_PART;
    const length = lengths[patternLengthKey(pattern, p)];
    return {
      pattern,
      part: p,
      variation: v,
      length: length == null ? 16 : length,
      mode,
      playing,
      currentStep,
      showPlayhead: playing && (mode === MODE_MANUAL_PLAY || pattern === currentPattern),
      selectedInstrument,
      editable: isEditMode(mode) || mode === MODE_PATTERN_CLEAR
    };
  }
);

export const keyFor = (view, instrument, step) =>
  stepKey(view.pattern, instrument, view.part, view.variation, step);

// ステップごとに、置かれている楽器 ID の一覧（[16][]）
export const stepInstrumentsSelector = createSelector(
  [viewSelector, getSteps],
  (view, steps) => {
    const out = [];
    for (let s = 0; s < 16; s++) {
      const ids = [];
      for (let id = 0; id <= 11; id++) if (steps[keyFor(view, id, s)]) ids.push(id);
      out.push(ids);
    }
    return out;
  }
);
