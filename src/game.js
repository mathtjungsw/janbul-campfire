export const HOUR = 3_600_000;
export const WEEK = 7 * 24 * HOUR;
export const FIRST_KST_MONDAY = Date.UTC(1970, 0, 4, 15);
export const WATCH_INTERVAL = 60_000;
export const WATCH_GRACE = 75_000;

export const stages = [
  { heat:0, hours:1, gain:12, title:'작은 불씨', fuel:'성냥', action:'성냥 긋기' },
  { heat:24, hours:3, gain:48, title:'잔가지불', fuel:'마른 잔가지', action:'마른 잔가지 넣기' },
  { heat:120, hours:6, gain:120, title:'모닥불', fuel:'쪼갠 장작', action:'쪼갠 장작 넣기' },
  { heat:480, hours:8, gain:184, title:'큰 모닥불', fuel:'굵은 통나무', action:'굵은 통나무 넣기' },
  { heat:1216, hours:12, gain:312, title:'숲을 밝히는 불', fuel:'장작 묶음', action:'장작 묶음 넣기' },
];

export const duration = tier => stages[tier].hours * HOUR;
export const MAX_DURATION = Math.max(...stages.map(stage => stage.hours)) * HOUR;
export const MAX_GAIN = Math.max(...stages.map(stage => stage.gain));
export const weekStart = time => FIRST_KST_MONDAY + Math.floor((time - FIRST_KST_MONDAY) / WEEK) * WEEK;
export const tierAt = heat => stages.findLastIndex(stage => heat >= stage.heat);

function effectiveElapsed(fire, time, preview = 0) {
  if (!fire?.at) return 0;
  if (time <= fire.at) return 0;
  const watch = fire.watch;
  const extra = time === fire.week + WEEK ? watch?.before ?? 0 : watch?.extra ?? 0;
  return Math.min(duration(fire.tier), time - fire.at + extra + preview);
}

export function earnedAt(fire, time, preview = 0) {
  if (!fire?.at) return 0;
  return Math.floor(effectiveElapsed(fire, time, preview) * stages[fire.tier].gain / duration(fire.tier));
}

export function weeklyHeat(fire, week, time) {
  if (!fire?.at) return 0;
  const bank = fire.week === week ? fire.bank : 0;
  return bank + Math.max(0, earnedAt(fire, Math.min(time, week + WEEK)) - earnedAt(fire, week));
}

export function statusAt(fire, time, preview = 0) {
  const heat = (fire?.base ?? 0) + earnedAt(fire, time, preview);
  const tier = tierAt(heat);
  const stage = stages[tier];
  const next = stages[tier + 1];
  const remaining = fire?.at ? duration(fire.tier) - effectiveElapsed(fire, time, preview) : 0;
  return {heat, tier, stage, next, remaining, active: remaining > 0 ? stages[fire.tier] : null};
}

export function watchChange(fire, id, mode, time) {
  const old = fire.watch;
  const keep = mode !== 'join';
  const elapsed = old ? Math.floor(time - old.time) : 0;
  if (keep && (old?.id !== id || elapsed < 0 || elapsed > WATCH_GRACE)) return null;
  if (!keep && old?.id && old.id !== id && elapsed <= WATCH_GRACE) return null;
  const claim = keep ? old.time + elapsed : 0;
  const before = keep ? Math.max(0, Math.min(claim, fire.week + WEEK) - old.time) : 0;
  return {
    id: mode === 'leave' ? '' : id,
    claim,
    extra: (old?.extra ?? 0) + (keep ? elapsed : 0),
    before: (old?.before ?? 0) + before,
  };
}

export const validAlias = name => /^[가-힣a-zA-Z0-9 _-]{2,12}$/.test(name) && /[가-힣a-zA-Z0-9]/.test(name);

export function newFire(fire, time, alias, op) {
  const state = statusAt(fire, time);
  if (state.active) throw new Error('fuel-active');
  const week = weekStart(time);
  const bank = weeklyHeat(fire, week, time);
  return {alias, base: state.heat, tier: state.tier, week, bank, bound: bank + state.stage.gain, op};
}

export const compareScores = (a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function scoreRows(rows, week, time) {
  return rows
    .map(row => ({id: row.id, alias: row.alias, score: weeklyHeat(row, week, time)}))
    .filter(row => row.score > 0)
    .sort(compareScores);
}

export function defaultAlias(uid) {
  let hash = 0;
  for (const char of uid) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return '불지기 ' + String(hash % 100000).padStart(5, '0');
}

export function remainingText(milliseconds) {
  const minutes = Math.max(1, Math.ceil(milliseconds / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  const rest = minutes % 60;
  if (days) return days + '일' + (hours ? ' ' + hours + '시간' : '');
  if (hours) return hours + '시간' + (rest ? ' ' + rest + '분' : '');
  return minutes + '분';
}
