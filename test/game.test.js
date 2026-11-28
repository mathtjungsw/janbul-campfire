import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, WEEK, earnedAt, newFire, scoreRows, stages, statusAt, weekStart, weeklyHeat } from '../src/game.js';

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
