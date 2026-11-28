import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { firebaseConfig } from './firebase-config.js';
import { cloudFor } from './cloud.js';
import { defaultAlias, remainingText, statusAt, weekStart } from './game.js';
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
let rankCache = null;
let rankRequest = null;
let installPrompt = null;
let art = null;
let sound = null;
let soundEnabled = stored('janbul:mute') === 'off';
let sceneKey = '';
let statusText = '';
let hiddenAt = 0;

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
  const oldHeat = snapshot ? statusAt(snapshot.fire,snapshot.time).heat : null;
  snapshot = result;
  localStart = performance.now();
  const heat = statusAt(result.fire,result.time).heat;
  if (showGain && oldHeat !== null && heat > oldHeat) note('자리 비운 동안 열기 +' + fmt(heat - oldHeat));
  remember(cacheKey(player.uid),JSON.stringify(result));
}

function guessedPrevious() {
  try { return JSON.parse(stored(cacheKey(player.uid))); } catch { return null; }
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
  const state = statusAt(ready ? snapshot.fire : null,connected ? clock() : (snapshot?.time ?? 0));
  $('signin').hidden = Boolean(player);
  $('signout').hidden = !player;
  $('ranks').hidden = !player;
  $('level').hidden = !ready;
  $('welcome').hidden = ready;
  $('title').textContent = state.stage.title;
  $('progress').hidden = !ready;
  $('fuel').hidden = !player;
  $('fuel').disabled = !ready || !connected || busy || Boolean(state.active);
  $('level').textContent = (state.tier + 1) + '단계';
  $('alias').hidden = !player;
  $('alias').textContent = player ? snapshot?.fire?.alias ?? defaultAlias(player.uid) : '';

  if (ready) {
    $('meter').hidden = !state.next;
    $('next').textContent = state.next ? '다음 연료 · ' + state.next.fuel : '누적 열기';
    $('heat').textContent = state.next ? '열기 ' + fmt(state.heat) + ' / ' + fmt(state.next.heat) : fmt(state.heat);
    const progress = state.next ? Math.floor(100 * (state.heat - state.stage.heat) / (state.next.heat - state.stage.heat)) : 100;
    $('meter').setAttribute('aria-valuenow',String(progress));
    $('fill').style.width = progress + '%';
  }

  $('fuel-label').textContent = busy ? '연료 넣는 중' : !ready ? '내 불 불러오는 중'
    : state.active ? (state.active.fuel === '성냥' ? '불씨 타는 중' : state.active.fuel + ' 타는 중') : state.stage.action;
  $('fuel-detail').textContent = state.active ? remainingText(state.remaining) + ' 남음'
    : ready ? (state.tier === 0 ? '불씨가 약 1시간 타요' : '약 ' + state.stage.hours + '시간 타요') : '';
  $('fuel-mark').textContent = state.active ? '·' : '+';

  const signature = state.tier + '/' + Boolean(state.active) + '/' + Boolean(snapshot?.fire);
  if (signature !== sceneKey) {
    sceneKey = signature;
    $('scene').dataset.stage = String(state.tier);
    $('backdrop').src = media + fallbackByTier[state.tier];
    art?.show(state.tier,Boolean(state.active),Boolean(snapshot?.fire));
    sound?.setFlame(Boolean(state.active),state.tier);
  }
  const info = rankCache?.info;
  const rank = info?.week === weekStart(clock()) ? info.myRank : null;
  $('ranks').firstChild.textContent = '주간 순위' + (rank ? ' ' + rank + '위 ' : ' ');
}

onAuthStateChanged(auth,async user => {
  player = user;
  cloud = user ? cloudFor(user,config.projectId,usingEmulator ? 'http://localhost:8093' : undefined) : null;
  snapshot = null;
  syncing = null;
  connected = false;
  rankCache = null;
  rankRequest = null;
  busy = false;
  $('signin').disabled = false;
  note('');
  setMessage('');
  if (!user) {
    if ($('rank-dialog').open) $('rank-dialog').close();
    render();
    return;
  }
  snapshot = guessedPrevious();
  render();
  await refresh(true);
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
  try { await signOut(auth); } catch { setMessage('로그아웃을 마치지 못했어요. 다시 눌러 주세요.'); }
});

$('fuel').addEventListener('click',async () => {
  if (!cloud || !snapshot || busy || statusAt(snapshot.fire,clock()).active) return;
  const origin = cloud;
  busy = true;
  render();
  try {
    const previous = snapshot.fire?.revision;
    if (!await refresh()) return;
    if (cloud !== origin) return;
    if (snapshot.fire?.revision !== previous || statusAt(snapshot.fire,snapshot.time).active) {
      note('다른 화면에서 불이 먼저 바뀌었어요.');
      return;
    }
    const updated = await cloud.fuel(snapshot);
    if (cloud !== origin) return;
    saveResult(updated);
    rankCache = null;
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
    }
  }
});

function showRanks(data) {
  const list = $('rank-list');
  list.replaceChildren();
  $('week-ends').textContent = '다음 집계까지 ' + remainingText(data.endsAt - clock());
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
    : '첫 열기가 쌓이면 순위에 참여해요.';
}

$('ranks').addEventListener('click',async () => {
  if (!cloud) return;
  if (!$('rank-dialog').open) $('rank-dialog').showModal();
  if (rankCache && rankCache.info.week === weekStart(clock()) && performance.now() - rankCache.at < 120_000) {
    showRanks(rankCache.info);
    return;
  }
  if (rankRequest) return;
  const origin = cloud;
  $('rank-list').replaceChildren();
  $('my-rank').textContent = '';
  $('week-ends').textContent = '';
  $('rank-message').hidden = false;
  $('rank-message').textContent = '순위를 불러오는 중이에요.';
  rankRequest = (async () => {
    try {
      if (!await refresh()) throw new Error('offline');
      if (cloud !== origin) return;
      const info = await origin.ranking(snapshot);
      if (cloud !== origin) return;
      rankCache = {info,at:performance.now()};
      showRanks(info);
      render();
    } catch {
      if (cloud === origin) $('rank-message').textContent = '순위를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.';
    } finally {
      if (cloud === origin) rankRequest = null;
    }
  })();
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
  connected = false;
  setMessage('연결이 돌아오면 내 불을 다시 확인해요.');
  render();
}
window.addEventListener('offline',markOffline);
window.addEventListener('online',() => refresh(true));
document.addEventListener('visibilitychange',() => {
  art?.setVisible(!document.hidden);
  if (document.hidden) {
    hiddenAt = Date.now();
    sound?.pause();
  }
  else {
    if (soundEnabled) sound?.resume();
    if (player && (!snapshot || Date.now() - hiddenAt > 15_000 || performance.now() - localStart > 30_000 || statusText)) refresh(true);
  }
});
setInterval(() => { if (!document.hidden && player) render(); },1000);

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
