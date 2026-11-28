import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { HOUR, WEEK, newFire, weekStart } from '../src/game.js';

const projectId = 'demo-janbul';
const rules = await readFile('firestore.rules','utf8');
const test = await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8093,rules}});
const google = {firebase:{sign_in_provider:'google.com'}};
const suffix = crypto.randomUUID();
const ownerId = 'first-owner-' + suffix;
const nameId = 'before-match-' + suffix;
const owner = test.authenticatedContext(ownerId,google).firestore();
const visitor = test.authenticatedContext('other-user',google).firestore();
const anonymous = test.authenticatedContext('anon',{firebase:{sign_in_provider:'anonymous'}}).firestore();
const publicDb = test.unauthenticatedContext().firestore();
const rec = db => doc(db,'fires',ownerId);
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
  });
  const ready = {...newFire(past,now,past.alias,newOperation()),at:serverTimestamp()};
  assert.equal(ready.bank,80);
  await assertFails(setDoc(rec(owner),{...ready,bank:81,bound:201}));
  await assertFails(setDoc(rec(owner),{...ready,op:past.op}));
  await assertSucceeds(setDoc(rec(owner),ready));
  await assertFails(setDoc(rec(owner),ready));

  const renamed = doc(owner,'fires',nameId);
  const namingUser = test.authenticatedContext(nameId,google).firestore();
  const namedFire = doc(namingUser,'fires',nameId);
  await assertFails(setDoc(renamed,{alias:'다른 불'}));
  await assertSucceeds(setDoc(namedFire,{alias:'밤의 불지기'}));
  await assertFails(updateDoc(namedFire,{alias:'__'}));
  await assertSucceeds(setDoc(namedFire,{...initial,alias:'밤의 불지기'}));
  await assertSucceeds(updateDoc(namedFire,{alias:'새로운 불'}));
  assert.equal((await getDoc(namedFire)).data().base,0);

  const view = newOperation();
  const otherView = newOperation();
  const first = {id:view,claim:0,extra:0,before:0,time:serverTimestamp()};
  await assertFails(updateDoc(namedFire,{watch:{...first,extra:1000}}));
  await assertSucceeds(updateDoc(namedFire,{watch:first}));
  await assertFails(updateDoc(namedFire,{watch:{...first,id:otherView}}));
  const last = Math.floor((await getDoc(namedFire)).data().watch.time.toMillis());
  const credit = 25;
  await assertFails(updateDoc(namedFire,{watch:{...first,claim:last+HOUR,extra:HOUR,before:HOUR}}));
  await assertFails(updateDoc(namedFire,{watch:{...first,claim:last+credit,extra:credit+1,before:credit}}));
  await new Promise(resolve => setTimeout(resolve,credit));
  await assertSucceeds(updateDoc(namedFire,{watch:{...first,claim:last+credit,extra:credit,before:credit}}));

  const cross = {at:week - 2*HOUR,tier:2,base:240,week:week-WEEK,bank:120,bound:240,
    op:newOperation(),alias:'밤의 불지기',watch:{id:'',time:week+1000,claim:0,extra:1800000,before:900000}};
  await test.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(),'fires',nameId),{
      ...cross,at:Timestamp.fromMillis(cross.at),watch:{...cross.watch,time:Timestamp.fromMillis(cross.watch.time)},
    });
  });
  const postMidnight = {...newFire(cross,now,cross.alias,newOperation()),at:serverTimestamp()};
  assert.equal(postMidnight.bank,75);
  await assertSucceeds(setDoc(namedFire,postMidnight));
  console.log('Firestore emulator: Google ownership, server clock, cadence, and weekly carry verified.');
} finally {
  await test.cleanup();
}
