import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { HOUR, WEEK, newFire, weekStart } from '../src/game.js';

const projectId = 'demo-janbul';
const rules = await readFile('firestore.rules','utf8');
const test = await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8093,rules}});
const google = {firebase:{sign_in_provider:'google.com'}};
const owner = test.authenticatedContext('first-owner',google).firestore();
const visitor = test.authenticatedContext('other-user',google).firestore();
const anonymous = test.authenticatedContext('anon',{firebase:{sign_in_provider:'anonymous'}}).firestore();
const publicDb = test.unauthenticatedContext().firestore();
const rec = db => doc(db,'fires','first-owner');
const newOperation = () => crypto.randomUUID();
const now = Date.now();
const week = weekStart(now);
const initial = {...newFire(null,now,'불지기 01377',newOperation()),at:serverTimestamp()};

try {
  await assertFails(setDoc(rec(anonymous),initial));
  await assertFails(setDoc(rec(visitor),initial));
  await assertFails(setDoc(rec(owner),{...initial,at:Timestamp.fromMillis(now - HOUR)}));
  await assertFails(setDoc(rec(owner),{...initial,base:2000,tier:4,bound:312}));
  await assertSucceeds(setDoc(rec(owner),initial));
  await assertSucceeds(getDoc(rec(owner)));
  await assertFails(getDoc(rec(visitor)));
  await assertSucceeds(getDocs(collection(visitor,'fires')));
  await assertFails(getDocs(collection(publicDb,'fires')));
  await assertFails(deleteDoc(rec(owner)));
  await assertFails(setDoc(rec(owner),{...initial,base:12,bank:12,bound:24,op:newOperation()}));

  const past = {at:week - 2 * HOUR,tier:2,base:240,week:week-WEEK,bank:120,bound:240,op:newOperation(),alias:'불지기 01377'};
  await test.withSecurityRulesDisabled(async context => {
    await setDoc(rec(context.firestore()),{...past,at:Timestamp.fromMillis(past.at)});
    await setDoc(doc(context.firestore(),'fires','concurrent'),{
      ...newFire(null,now-HOUR*2,'불지기 02021',newOperation()),at:Timestamp.fromMillis(now-HOUR*2),
    });
  });
  const ready = {...newFire(past,now,past.alias,newOperation()),at:serverTimestamp()};
  assert.equal(ready.bank,80);
  await assertFails(setDoc(rec(owner),{...ready,bank:81,bound:201}));
  await assertFails(setDoc(rec(owner),{...ready,op:past.op}));
  await assertSucceeds(setDoc(rec(owner),ready));
  await assertFails(setDoc(rec(owner),ready));
  console.log('Firestore emulator: Google ownership, server clock, cadence, and weekly carry verified.');
} finally {
  await test.cleanup();
}
