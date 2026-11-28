import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { firebaseConfig } from './firebase-config.js';
import { cloudFor } from './cloud.js';
import { WATCH_GRACE, WATCH_INTERVAL, WEEK, defaultAlias, remainingText, scoreRows, statusAt, validAlias, weekStart, weeklyHeat } from './game.js';
import './style.css';

const $ = id => document.getElementById(id);
const fmt = value => value.toLocaleString('ko-KR');
const usingEmulator = import.meta.env.DEV && import.meta.env.VITE_FIREBASE_EMULATOR === '1';
const config = usingEmulator
  ? {...firebaseConfig,projectId:'demo-janbul',authDomain:'localhost'}
  : firebaseConfig;
const auth = getAuth(initializeApp(config));
if (usingEmulator) connectAuthEmulator(auth,'http://localhost:9095',{disableWarnings:true});
auth.languageCode = 'ko';
const google = new GoogleAuthProvider();
google.setCustomParameters({prompt:'select_account'});
const media = import.meta.env.BASE_URL + 'media/';
const fallbackByTier = ['ember.webp','ember.webp','fire.webp','fire.webp','bonfire.webp'];
const cacheKey = uid => 'janbul:fire:' + uid;

let player = null;
let cloud = null;
let snapshot = null;
let localStart = 0;
let connected = false;
let syncing = null;
let busy = false;
let liveRanks = null;
let lastRank = null;
let lastRankView = '';
let personalCheckAt = 0;
let personalRequest = null;
let installPrompt = null;
let art = null;
let sound = null;
let soundEnabled = stored('janbul:mute') === 'off';
let sceneKey = '';
let statusText = '';
let hiddenAt = 0;
const watchId = viewId();
let watchRun = 0;
let watchReady = false;
let watchTask = null;
let watchNext = 0;

function viewId() {
  const fresh = crypto.randomUUID();
  try {
    const id = sessionStorage.getItem('janbul:view') || fresh;
    sessionStorage.setItem('janbul:view',id);
    return id;
  } catch { return fresh; }
}

function stored(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function remember(key,value) {
  try { localStorage.setItem(key,value); } catch { /* A browser may disable storage. */ }
}

function setMessage(text) {
  statusText = text;
  $('connection').hidden = !text;
  $('connection').textContent = text;
}

function note(text) {
  $('note').hidden = !text;
  $('note').textContent = text;
}

function clock() {
  return snapshot ? snapshot.time + Math.max(0,performance.now() - localStart) : 0;
}

function saveResult(result,{showGain=false}={}) {
  if (snapshot && connected && result.time < snapshot.time) return;
  const oldHeat = snapshot ? statusAt(snapshot.fire,snapshot.time).heat : null;
  snapshot = result;
  localStart = performance.now();
  const heat = statusAt(result.fire,result.time).heat;
  if (showGain && oldHeat !== null && heat > oldHeat) note('자리 비운 동안 열기 +' + fmt(heat - oldHeat));
  remember(cacheKey(player.uid),JSON.stringify({...result,savedOn:Date.now()}));
}

function guessedPrevious() {
  try { return JSON.parse(stored(cacheKey(player.uid))); } catch { return null; }
}

function previewTime(now) {
  const watch = snapshot?.fire?.watch;
  if (!watchReady || !connected || document.hidden || watch?.id !== watchId) return 0;
  return Math.max(0,Math.min(WATCH_GRACE,now - watch.time));
}

function resetWatch() {
  watchRun++;
  watchReady = false;
  watchNext = 0;
}

function pulseWatch(mode, time=clock()) {
  if (!snapshot?.fire?.at || !cloud || !connected || watchTask) return;
  const origin = cloud;
  const run = watchRun;
  const action = origin.watch(snapshot,watchId,mode,time);
  if (!action) {
    watchNext = performance.now() + 15_000;
    if (mode === 'tick') watchReady = false;
    return;
  }
  watchTask = (async () => {
    try {
      const updated = await action;
      if (cloud !== origin) return;
      saveResult(updated);
      if (watchRun === run) watchReady = mode !== 'leave' && !document.hidden;
      watchNext = performance.now() + WATCH_INTERVAL;
    } catch {
      if (cloud === origin) {
        watchReady = false;
        if (!document.hidden) await refresh();
        watchNext = performance.now() + 10_000;
      }
    } finally {
      watchTask = null;
      if (cloud === origin) render();
    }
  })();
}

function maintainWatch() {
  if (!connected || !snapshot?.fire?.at || document.hidden || busy || syncing || watchTask) return;
  const now = clock();
  if (!statusAt(snapshot.fire,now).active) return;
  if (!watchReady) {
    if (performance.now() >= watchNext) pulseWatch('join',now);
  } else if (performance.now() >= watchNext || !statusAt(snapshot.fire,now,previewTime(now)).active) {
    pulseWatch('tick',now);
  }
}

async function refresh(showGain=false) {
  if (!cloud) return false;
  if (syncing) return syncing;
  const origin = cloud;
  syncing = (async () => {
    try {
      const fresh = await origin.read();
      if (cloud !== origin) return false;
      saveResult(fresh,{showGain});
      connected = true;
      setMessage('');
      return true;
    } catch {
      if (cloud !== origin) return false;
      connected = false;
      setMessage('연결이 끊겼어요. 인터넷이 돌아오면 불을 이어서 볼 수 있어요.');
      return false;
    } finally {
      if (cloud === origin) {
        syncing = null;
        render();
      }
    }
  })();
  return syncing;
}

function render() {
  const ready = Boolean(player && snapshot);
  const time = clock();
  const preview = previewTime(time);
  const state = statusAt(ready ? snapshot.fire : null,time,preview);
  const confirmed = statusAt(snapshot?.fire,time);
  const double = Boolean(watchReady && connected && !document.hidden && confirmed.active);
  $('signin').hidden = Boolean(player);
  $('signout').hidden = !player;
  $('ranks').hidden = !player;
  $('level').hidden = !ready;
  $('welcome').hidden = ready;
  $('title').textContent = state.stage.title;
  $('progress').hidden = !ready;
  $('fuel').hidden = !player;
  $('fuel').disabled = !ready || !connected || busy || Boolean(confirmed.active);
  $('level').textContent = (state.tier + 1) + '단계';
  $('alias').hidden = !player;
  $('alias').textContent = player ? snapshot?.fire?.alias ?? defaultAlias(player.uid) : '';
  $('speed').hidden = !confirmed.active;
  $('speed').textContent = double ? '2배 속도로 타는 중' : '기본 속도로 타는 중';

  if (ready) {
    $('meter').hidden = !state.next;
    $('next').textContent = state.next ? '다음 연료 · ' + state.next.fuel : '누적 열기';
    $('heat').textContent = state.next ? '열기 ' + fmt(state.heat) + ' / ' + fmt(state.next.heat) : fmt(state.heat);
    const progress = state.next ? Math.floor(100 * (state.heat - state.stage.heat) / (state.next.heat - state.stage.heat)) : 100;
    $('meter').setAttribute('aria-valuenow',String(progress));
    $('fill').style.width = progress + '%';
  }

  $('fuel-label').textContent = busy ? '연료 넣는 중' : !ready ? '내 불 불러오는 중'
    : confirmed.active && !state.active ? '연료가 다 탔는지 확인 중'
    : state.active ? (state.active.fuel === '성냥' ? '불씨 타는 중' : state.active.fuel + ' 타는 중') : state.stage.action;
  $('fuel-detail').textContent = state.active ? remainingText(state.remaining / (double ? 2 : 1)) + ' 남음'
    : ready ? (state.tier === 0 ? '불씨가 약 1시간 타요' : '약 ' + state.stage.hours + '시간 타요') : '';
  $('fuel-mark').textContent = state.active ? '·' : '+';

  const signature = state.tier + '/' + Boolean(state.active) + '/' + Boolean(snapshot?.fire?.at);
  if (signature !== sceneKey) {
    sceneKey = signature;
    $('scene').dataset.stage = String(state.tier);
    $('backdrop').src = media + fallbackByTier[state.tier];
    art?.show(state.tier,Boolean(state.active),Boolean(snapshot?.fire?.at));
    sound?.setFlame(Boolean(state.active),state.tier);
  }
  const rank = liveRanks && lastRank?.week === weekStart(time) ? lastRank.myRank : null;
  $('ranks').firstChild.textContent = '주간 순위' + (rank ? ' ' + rank + '위 ' : ' ');
}

onAuthStateChanged(auth,async user => {
  player = user;
  cloud = user ? cloudFor(user,config.projectId,usingEmulator ? 'http://localhost:8093' : undefined) : null;
  snapshot = null;
  syncing = null;
  connected = false;
  stopRanks();
  lastRank = null;
  resetWatch();
  busy = false;
  $('signin').disabled = false;
  note('');
  setMessage('');
  if (!user) {
    if ($('rank-dialog').open) $('rank-dialog').close();
    if ($('alias-dialog').open) $('alias-dialog').close();
    render();
    return;
  }
  snapshot = guessedPrevious();
  localStart = performance.now() - (snapshot?.savedOn ? Math.max(0,Date.now() - snapshot.savedOn) : 0);
  render();
  await refresh(true);
  maintainWatch();
});

$('signin').addEventListener('click',async () => {
  $('signin').disabled = true;
  setMessage('');
  try {
    await signInWithPopup(auth,google);
  } catch (error) {
    if (error.code === 'auth/popup-blocked') {
      setMessage('크롬에서 팝업을 허용한 뒤, 구글 로그인을 다시 눌러 주세요.');
    } else if (error.code !== 'auth/popup-closed-by-user' && error.code !== 'auth/cancelled-popup-request') {
      setMessage('구글 로그인에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    }
  } finally {
    $('signin').disabled = false;
  }
});
$('signout').addEventListener('click',async () => {
  const end = clock();
  const wasWatching = watchReady;
  resetWatch();
  try {
    await watchTask;
    if (wasWatching) {
      pulseWatch('leave',end);
      await watchTask;
    }
    await signOut(auth);
  } catch { setMessage('로그아웃을 마치지 못했어요. 다시 눌러 주세요.'); }
});

$('fuel').addEventListener('click',async () => {
  if (!cloud || !snapshot || busy || statusAt(snapshot.fire,clock()).active) return;
  const origin = cloud;
  busy = true;
  render();
  try {
    await watchTask;
    if (cloud !== origin) return;
    const previous = snapshot.fire?.op;
    if (!await refresh()) return;
    if (cloud !== origin) return;
    if (snapshot.fire?.op !== previous || statusAt(snapshot.fire,snapshot.time).active) {
      note('다른 화면에서 불이 먼저 바뀌었어요.');
      return;
    }
    const updated = await cloud.fuel(snapshot);
    if (cloud !== origin) return;
    saveResult(updated);
    resetWatch();
    art?.burst();
    sound?.spark();
    note('불에 연료를 넣었어요.');
  } catch {
    if (cloud !== origin) return;
    if (await refresh()) setMessage('연료 상태를 새로 확인했어요. 버튼이 열려 있으면 다시 눌러 주세요.');
  } finally {
    if (cloud === origin) {
      busy = false;
      render();
      maintainWatch();
    }
  }
});

function showRanks(data) {
  const view = JSON.stringify(data);
  if (view === lastRankView) return;
  lastRankView = view;
  const list = $('rank-list');
  list.replaceChildren();
  $('week-ends').textContent = '다음 집계까지 ' + data.remaining;
  $('rank-live').hidden = false;
  $('rank-message').hidden = data.leading.length > 0;
  $('rank-message').textContent = '이번 주에 쌓인 열기를 기다리고 있어요.';
  for (const entry of data.leading) {
    const item = document.createElement('li');
    if (entry.id === player.uid) item.className = 'mine';
    const position = document.createElement('strong');
    position.className = 'place';
    position.textContent = entry.rank;
    const name = document.createElement('span');
    name.textContent = entry.alias + (entry.id === player.uid ? ' · 나' : '');
    const score = document.createElement('strong');
    score.textContent = fmt(entry.score) + ' 열기';
    item.append(position,name,score);
    list.append(item);
  }
  $('my-rank').textContent = data.myRank ? '내 순위 ' + data.myRank + '위 · ' + fmt(data.myScore) + ' 열기'
    : data.myScore ? '내 열기 ' + fmt(data.myScore) + ' · 순위 확인 중' : '첫 열기가 쌓이면 순위에 참여해요.';
}

function stopRanks() {
  liveRanks?.subscription?.stop();
  liveRanks = null;
  personalRequest = null;
  personalCheckAt = 0;
  lastRankView = '';
  $('rank-live').hidden = true;
}

function updateRanks() {
  if (!liveRanks?.rows || !connected || document.hidden) return;
  const now = clock();
  const week = weekStart(now);
  if (week !== liveRanks.week) { startRanks(); return; }
  const candidates = scoreRows(liveRanks.rows,week,now);
  const cutoff = candidates[19]?.score ?? 0;
  if (liveRanks.edge !== null && cutoff <= liveRanks.edge) {
    liveRanks.rows = null;
    liveRanks.subscription.expand();
    return;
  }
  const leading = candidates.slice(0,20).map(row => ({
    ...row,rank:candidates.findIndex(candidate => candidate.score === row.score) + 1,
  }));
  const ownRow = liveRanks.rows.find(row => row.id === player.uid);
  const myScore = weeklyHeat(ownRow ?? snapshot.fire,week,now);
  const exactHere = liveRanks.edge === null || myScore > liveRanks.edge;
  const myRank = myScore > 0 && exactHere
    ? candidates.filter(row => row.score > myScore).length + 1
    : myScore && lastRank?.week === week ? lastRank.myRank : null;
  if (myScore && !exactHere) checkPersonalRank();
  lastRank = {week,myRank};
  showRanks({leading,myScore,myRank,remaining:remainingText(week + WEEK - now)});
}

function checkPersonalRank() {
  if (personalRequest || performance.now() < personalCheckAt) return;
  const live = liveRanks;
  const origin = cloud;
  personalCheckAt = performance.now() + WATCH_INTERVAL;
  personalRequest = (async () => {
    try {
      const data = await origin.personalRank(await origin.read());
      if (liveRanks === live && data.week === live.week) lastRank = data;
    } catch { /* Keep displaying the live top of the table. */ }
    finally { if (liveRanks === live) personalRequest = null; }
  })();
}

async function startRanks() {
  stopRanks();
  if (!cloud || document.hidden || !$('rank-dialog').open) return;
  const origin = cloud;
  const live = {week:0,subscription:null,rows:null,edge:null};
  liveRanks = live;
  $('rank-list').replaceChildren();
  $('my-rank').textContent = '';
  $('week-ends').textContent = '';
  $('rank-message').hidden = false;
  $('rank-message').textContent = '순위를 불러오는 중이에요.';
  const unavailable = () => {
    if (liveRanks !== live) return;
    stopRanks();
    $('rank-message').hidden = false;
    $('rank-message').textContent = '순위를 불러오지 못했어요. 연결을 확인하고 다시 열어 주세요.';
  };
  try {
    if (!await refresh()) { unavailable(); return; }
    const {watchRanks} = await import('./live-ranks.js');
    if (cloud !== origin || liveRanks !== live) return;
    live.week = weekStart(clock());
    live.subscription = watchRanks(auth.app,usingEmulator,live.week,(rows,edge) => {
      if (liveRanks !== live) return;
      live.rows = rows;
      live.edge = edge;
      updateRanks();
    },unavailable);
  } catch { unavailable(); }
}

$('ranks').addEventListener('click',() => {
  if (!cloud || $('rank-dialog').open) return;
  $('rank-dialog').showModal();
  startRanks();
});
$('rank-dialog').addEventListener('close',stopRanks);

$('help').addEventListener('click',() => $('help-dialog').showModal());
$('alias').addEventListener('click',() => {
  if (!player) return;
  $('alias-input').value = $('alias').textContent;
  $('alias-error').hidden = true;
  $('alias-dialog').showModal();
  $('alias-input').focus();
  $('alias-input').select();
});

$('alias-form').addEventListener('submit',async event => {
  event.preventDefault();
  const alias = $('alias-input').value.trim().normalize('NFC');
  function aliasError(message) {
    $('alias-error').textContent = message;
    $('alias-error').hidden = !message;
  }
  if (!validAlias(alias)) { aliasError('한글이나 영문, 숫자를 포함해 2~12자로 입력해 주세요.'); return; }
  if (!cloud) return;
  const origin = cloud;
  const button = $('alias-save');
  button.disabled = true;
  aliasError('');
  try {
    await watchTask;
    if (cloud !== origin || !await refresh()) throw new Error('offline');
    const updated = await origin.rename(snapshot,alias);
    if (cloud !== origin) return;
    saveResult(updated);
    $('alias-dialog').close();
    render();
  } catch {
    if (cloud === origin) aliasError('이름을 저장하지 못했어요. 인터넷에 연결한 뒤 다시 눌러 주세요.');
  } finally { button.disabled = false; }
});

function updateSound() {
  $('sound').setAttribute('aria-pressed',String(soundEnabled));
  $('sound').setAttribute('aria-label',soundEnabled ? '모닥불 소리 끄기' : '모닥불 소리 켜기');
}
$('sound').addEventListener('click',async () => {
  const enable = !soundEnabled || (soundEnabled && !sound);
  if (enable && !sound) {
    try { sound = (await import('./sound.js')).createSound(); }
    catch { soundEnabled = false; updateSound(); return; }
  }
  soundEnabled = enable;
  remember('janbul:mute',soundEnabled ? 'off' : 'on');
  updateSound();
  if (sound) {
    const state = statusAt(snapshot?.fire,clock());
    sound.setFlame(Boolean(state.active),state.tier);
    if (enable) await sound.resume();
    else await sound.pause();
  }
});
updateSound();

function markOffline() {
  if (!player) return;
  resetWatch();
  stopRanks();
  connected = false;
  setMessage('연결이 끊겨 기본 속도로 타고 있어요. 다시 연결하면 진행 기록을 확인해요.');
  if ($('rank-dialog').open) {
    $('rank-message').hidden = false;
    $('rank-message').textContent = '연결이 돌아오면 실시간 순위를 다시 표시해요.';
  }
  render();
}
window.addEventListener('offline',markOffline);
window.addEventListener('online',async () => {
  if ($('rank-dialog').open) await startRanks();
  else await refresh(true);
  maintainWatch();
});
document.addEventListener('visibilitychange',() => {
  art?.setVisible(!document.hidden);
  if (document.hidden) {
    hiddenAt = Date.now();
    const end = clock();
    const wasWatching = watchReady;
    const origin = cloud;
    const run = watchRun + 1;
    resetWatch();
    if (wasWatching) {
      const closeWatch = () => {
        if (cloud === origin && run === watchRun && document.hidden) pulseWatch('leave',end);
      };
      if (watchTask) watchTask.then(closeWatch);
      else closeWatch();
    }
    stopRanks();
    sound?.pause();
  }
  else {
    resetWatch();
    if (soundEnabled) sound?.resume();
    if ($('rank-dialog').open) startRanks();
    else if (player && (!snapshot || Date.now() - hiddenAt > 15_000 || performance.now() - localStart > 30_000 || statusText)) refresh(true);
  }
});
setInterval(() => {
  if (document.hidden || !player) return;
  maintainWatch();
  if (liveRanks) updateRanks();
  render();
},1000);

window.addEventListener('beforeinstallprompt',event => {
  event.preventDefault();
  installPrompt = event;
  $('install').hidden = false;
});
$('install').addEventListener('click',async () => {
  const pending = installPrompt;
  installPrompt = null;
  $('install').hidden = true;
  await pending?.prompt();
});
window.addEventListener('appinstalled',() => { $('install').hidden = true; });
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load',() => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {});
  });
}

async function loadVisual() {
  try {
    const {createVisual} = await import('./visual.js');
    art = await createVisual($('visual'),media);
    sceneKey = '';
    render();
    art.setVisible(!document.hidden);
  } catch { /* The Blender render is already visible. */ }
}
render();
requestAnimationFrame(() => setTimeout(loadVisual,50));
