import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, WATCH_GRACE, WEEK, earnedAt, newFire, scoreRows, stages, statusAt, validAlias, watchChange, weekStart, weeklyHeat } from '../src/game.js';

test('five stages advance in hours and no fuel continues after it is spent', () => {
  const start = Date.parse('2026-11-30T00:00:00+09:00');
  let fire = null;
  let time = start;
  const waits = [];
  for (let tier = 0; tier < stages.length - 1; tier++) {
    const beginning = time;
    while (statusAt(fire,time).tier === tier) {
      const fuel = newFire(fire,time,'불지기 01377','request');
      fire = {...fuel,at:time};
      assert.throws(() => newFire(fire,time + 1,'불지기 01377','duplicate'),/fuel-active/);
      time += HOUR * stages[tier].hours;
    }
    waits.push((time - beginning) / HOUR);
  }
  assert.deepEqual(waits,[2,6,18,32]);
  assert.equal(statusAt(fire,start + 58 * HOUR).tier,4);
  assert.equal(statusAt(fire,start + 6000 * HOUR).heat,1216);
  assert.equal(statusAt(fire,start + 6000 * HOUR).remaining,0);
});

test('Sunday fuel splits integer heat across Korean-time weekly boundaries', () => {
  const monday = Date.parse('2026-11-30T00:00:00+09:00');
  assert.equal(weekStart(monday),monday);
  assert.equal(weekStart(monday - 1),monday - WEEK);
  const fire = {at:monday - 2 * HOUR,tier:2,week:monday - WEEK,bank:100,base:240};
  assert.equal(weeklyHeat(fire,monday - WEEK,monday),140);
  assert.equal(weeklyHeat(fire,monday,monday + 8 * HOUR),80);
  assert.equal(weeklyHeat(fire,monday + WEEK,monday + WEEK),0);
  const next = newFire(fire,monday + 8 * HOUR,'불지기 01377','new');
  assert.equal(next.base,360);
  assert.equal(next.bank,80);
  assert.equal(next.bound,200);
  const offsetFire = {...fire,at:monday - 2 * HOUR - 60_000};
  assert.equal(earnedAt(offsetFire,monday),40);
  assert.equal(weeklyHeat(offsetFire,monday,monday + 8 * HOUR),80);
});

test('rank sorts actual elapsed score, not the score a new fuel could reach', () => {
  const monday = Date.parse('2026-11-30T00:00:00+09:00');
  const time = monday + HOUR * 12;
  const rows = [
    {id:'a',alias:'먼 불',at:time,tier:4,week:monday,bank:0},
    {id:'b',alias:'작은 불',at:time-HOUR,tier:0,week:monday,bank:12},
    {id:'c',alias:'작은 불 둘',at:time-HOUR,tier:0,week:monday,bank:12},
  ];
  assert.deepEqual(scoreRows(rows,monday,time).map(row => [row.id,row.score]),[['b',24],['c',24]]);
});

test('a saved foreground window adds only its own time and unattended fire is still 1×', () => {
  const start = Date.parse('2026-11-30T00:00:00+09:00');
  const id = 'owned';
  const fire = {...newFire(null,start,'불지기 01234','fuel'),at:start};
  assert.deepEqual(watchChange(fire,id,'join',start),{id,claim:0,extra:0,before:0});
  fire.watch = {id,time:start,extra:0,before:0};
  assert.equal(watchChange(fire,'other','join',start+35_000),null);
  assert.equal(watchChange(fire,id,'tick',start+WATCH_GRACE+1),null);
  assert.equal(watchChange(fire,'other','join',start+WATCH_GRACE+1).extra,0);
  const stop = watchChange(fire,id,'leave',start+60_000);
  fire.watch = {...stop,time:start+60_000};
  assert.equal(stop.id,'');
  assert.equal(statusAt(fire,start+60_000).remaining,HOUR-120_000);
  assert.equal(statusAt(fire,start+120_000).remaining,HOUR-180_000);
  assert.equal(statusAt(fire,start+HOUR-60_000).heat,12);
});

test('a watch checkpoint splitting midnight credits the correct week', () => {
  const monday = Date.parse('2026-11-30T00:00:00+09:00');
  const at = monday-32*60_000;
  const id = 'owned';
  const fire = {...newFire(null,at,'불지기 00000','fuel'),at,
    watch:{id,time:monday-30_000,extra:300_000,before:300_000}};
  const update = watchChange(fire,id,'tick',monday+30_000);
  assert.equal(update.extra,360_000);
  assert.equal(update.before,330_000);
  fire.watch = {...update,time:monday+30_000};
  assert.equal(weeklyHeat(fire,monday-WEEK,monday+HOUR),7);
  assert.equal(weeklyHeat(fire,monday,monday+HOUR),5);
});

test('an alias saved before the first match does not start a fire', () => {
  assert.equal(statusAt({alias:'밤의 불지기'},Date.now()).heat,0);
  assert.equal(statusAt({alias:'밤의 불지기'},Date.now()).active,null);
  assert.ok(validAlias('밤의 불지기'));
  assert.ok(!validAlias('🔥불'));
  assert.ok(!validAlias('  _'));
});
