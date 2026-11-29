// 聴取テスト: 方向・距離を真上の図で回答し、外在化を 0〜3 で評価。結果は CSV で保存
export const EXT_LABELS = ['0: 頭の中', '1: 頭の表面・耳元', '2: 頭のすぐ外', '3: はっきり離れた場所'];

const wrap180 = (a) => {
  let x = ((a + 180) % 360 + 360) % 360 - 180;
  if (x === -180) x = 180;
  return x;
};

export function scoreTrial(t) {
  const err = wrap180(t.respAz - t.targetAz);
  // 前後取り違え: 両耳軸で反転した位置のほうが近いか。真横 ±15° は判定しない
  const lateral = Math.abs(Math.abs(wrap180(t.targetAz)) - 90) < 15;
  let fb = null;
  let resolved = err;
  if (!lateral) {
    const mirror = wrap180(180 - t.targetAz);
    const errM = wrap180(t.respAz - mirror);
    fb = Math.abs(errM) < Math.abs(err);
    if (fb) resolved = errM;
  }
  return {
    azErr: err,
    fb,
    azErrResolved: resolved,
    distLog2: Math.log2(t.respDist / t.targetDist),
  };
}

export class ListeningTest {
  constructor() {
    this.results = [];
    this.queue = [];
    this.current = null;
  }

  start({ azimuths, distances, reps, condition, conditionFields }) {
    const list = [];
    for (let r = 0; r < reps; r++) for (const az of azimuths) for (const d of distances) list.push({ az, d });
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    this.queue = list;
    this.total = list.length;
    this.condition = condition;
    this.conditionFields = conditionFields;
    this.sessionId = new Date().toISOString();
    return this.next();
  }

  next() {
    const t = this.queue.shift();
    if (!t) {
      this.current = null;
      return null;
    }
    this.current = { ...t, index: this.total - this.queue.length, startedAt: performance.now() };
    return this.current;
  }

  answer({ respAz, respDist, ext }) {
    const c = this.current;
    const row = {
      session: this.sessionId,
      condition: this.condition,
      ...this.conditionFields,
      trial: c.index,
      targetAz: c.az,
      targetDist: c.d,
      targetEl: 0,
      respAz: Math.round(respAz * 10) / 10,
      respDist: Math.round(respDist * 100) / 100,
      ext,
      rtMs: Math.round(performance.now() - c.startedAt),
    };
    Object.assign(row, scoreTrial({ targetAz: row.targetAz, targetDist: row.targetDist, respAz: row.respAz, respDist: row.respDist }));
    this.results.push(row);
    return this.next();
  }

  summary(condition) {
    const rows = this.results.filter((r) => !condition || r.condition === condition);
    const fbRows = rows.filter((r) => r.fb !== null);
    const fbRate = fbRows.length ? fbRows.filter((r) => r.fb).length / fbRows.length : NaN;
    const meanAbs = rows.length ? rows.reduce((s, r) => s + Math.abs(r.azErrResolved), 0) / rows.length : NaN;
    const ext = rows.length ? rows.reduce((s, r) => s + r.ext, 0) / rows.length : NaN;
    const byDist = {};
    for (const r of rows) (byDist[r.targetDist] ||= []).push(r.respDist);
    const med = (a) => {
      const s = [...a].sort((x, y) => x - y);
      return s[Math.floor(s.length / 2)];
    };
    const dist = Object.keys(byDist)
      .map(Number)
      .sort((a, b) => a - b)
      .map((d) => ({ target: d, medianResp: med(byDist[d]), n: byDist[d].length }));
    return { n: rows.length, fbRate, meanAbs, ext, dist };
  }

  conditions() {
    return [...new Set(this.results.map((r) => r.condition))];
  }

  toCsv() {
    if (!this.results.length) return '';
    const cols = Object.keys(this.results[0]);
    const esc = (v) => {
      if (v === null || v === undefined) return '';
      const s = typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [cols.join(','), ...this.results.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
  }
}
