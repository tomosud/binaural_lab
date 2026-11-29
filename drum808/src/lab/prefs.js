// binaural_lab: 画面の小さな設定（番号バッジの表示など）。localStorage が使えなくても既定値で動く
const KEY = "binaural-lab-808-prefs";
let prefs = { badges: true };
try {
  prefs = { ...prefs, ...JSON.parse(window.localStorage.getItem(KEY) || "{}") };
} catch (e) {
  /* 既定値 */
}
const listeners = new Set();
function save() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch (e) {
    /* 保存できなくても動く */
  }
}
export const getBadgePref = () => prefs.badges;
export function setBadgePref(v) {
  prefs.badges = v;
  save();
  for (const l of listeners) l(v);
}
export function subscribeBadgePref(l) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function getPref(name, dflt) {
  return prefs[name] === undefined ? dflt : prefs[name];
}
export function setPref(name, v) {
  prefs[name] = v;
  save();
}
