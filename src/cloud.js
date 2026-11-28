import { MAX_DURATION, MAX_GAIN, WEEK, defaultAlias, newFire, scoreRows, weekStart, weeklyHeat } from './game.js';

const int = value => ({integerValue:String(value)});
const timestamp = time => ({timestampValue:new Date(time).toISOString()});
const compare = (fieldPath, op, value) => ({fieldFilter:{field:{fieldPath},op,value}});
const and = (...filters) => ({compositeFilter:{op:'AND',filters}});
const by = (fieldPath, direction='DESCENDING') => ({field:{fieldPath},direction});

function unpack(doc) {
  if (!doc) return null;
  const fire = {};
  for (const [key,value] of Object.entries(doc.fields)) {
    if ('timestampValue' in value) fire[key] = Date.parse(value.timestampValue);
    else if ('integerValue' in value) fire[key] = Number(value.integerValue);
    else if ('stringValue' in value) fire[key] = value.stringValue;
  }
  return {...fire,id:doc.name.split('/').at(-1),revision:doc.updateTime,name:doc.name};
}

export function cloudFor(user, projectId, origin='https://firestore.googleapis.com') {
  const database = 'projects/' + projectId + '/databases/(default)';
  const endpoint = origin + '/v1/' + database + '/documents';
  const name = database + '/documents/fires/' + user.uid;
  const pendingName = 'janbul:pending:' + user.uid;

  async function request(path, body) {
    const token = await user.getIdToken();
    const response = await fetch(endpoint + ':' + path, {
      method:'POST',
      headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
      body:JSON.stringify(body),
      signal:AbortSignal.timeout(15000),
    });
    const result = await response.json();
    if (!response.ok) {
      const error = new Error(result.error?.status || 'firestore-request');
      error.status = response.status;
      throw error;
    }
    return result;
  }

  async function read() {
    const result = await request('batchGet',{documents:[name]});
    const row = result[0];
    if (!row?.readTime) throw new Error('server-clock-unavailable');
    return {fire:unpack(row.found),readTime:row.readTime,time:Date.parse(row.readTime)};
  }

  function readPending() {
    try { return JSON.parse(localStorage.getItem(pendingName)); } catch { return null; }
  }

  function remember(value) {
    try {
      if (value) localStorage.setItem(pendingName,JSON.stringify(value));
      else localStorage.removeItem(pendingName);
    } catch { /* The commit still has a revision precondition. */ }
  }

  async function fuel(snapshot) {
    const revision = snapshot.fire?.revision ?? null;
    let pending = readPending();
    if (!pending || pending.revision !== revision) {
      pending = {revision,op:crypto.randomUUID()};
      remember(pending);
    }
    const alias = snapshot.fire?.alias ?? defaultAlias(user.uid);
    for (let attempt = 0; attempt < 2; attempt++) {
      const data = newFire(snapshot.fire,snapshot.time,alias,pending.op);
      const fields = Object.fromEntries(Object.entries(data).map(([key,value]) => [
        key, typeof value === 'number' ? int(value) : {stringValue:value},
      ]));
      try {
        const result = await request('commit',{writes:[{
          update:{name,fields},
          currentDocument:revision ? {updateTime:revision} : {exists:false},
          updateTransforms:[{fieldPath:'at',setToServerValue:'REQUEST_TIME'}],
        }]});
        const readTime = result.commitTime;
        const time = Date.parse(readTime);
        const resultOfWrite = result.writeResults[0];
        const at = Date.parse(resultOfWrite.transformResults[0].timestampValue);
        remember(null);
        return {time,readTime,fire:{...data,at,id:user.uid,name,revision:resultOfWrite.updateTime}};
      } catch (error) {
        // A request can succeed at Firebase even when its response never reached the browser.
        const current = await read();
        if (current.fire?.op === pending.op || (current.fire?.revision ?? null) !== revision) {
          remember(null);
          return current;
        }
        const changedWeek = weekStart(current.time) !== data.week;
        if (attempt === 0 && (changedWeek || !error.status)) {
          snapshot = current;
          continue;
        }
        throw error;
      }
    }
  }

  const currentWeek = week => compare('week','EQUAL',int(week));
  async function rankedPages(filter,orderBy,readTime,stop) {
    const rows = [];
    let query = {from:[{collectionId:'fires'}],where:filter,orderBy,limit:24};
    for (;;) {
      const result = await request('runQuery',{structuredQuery:query,readTime});
      const page = result.flatMap(row => row.document ? [unpack(row.document)] : []);
      rows.push(...page);
      const tail = page.at(-1);
      if (page.length < 24 || stop?.(rows,tail)) return rows;
      const key = orderBy[0].field.fieldPath === 'bound' ? int(tail.bound) : timestamp(tail.at);
      // A Firestore cursor must keep the precision of the timestamp in the original document.
      if ('timestampValue' in key) key.timestampValue = result.find(item => item.document?.name === tail.name).document.fields.at.timestampValue;
      query = {...query,startAt:{values:[key,{referenceValue:tail.name}],before:false}};
    }
  }

  async function count(filter,readTime) {
    const result = await request('runAggregationQuery',{structuredAggregationQuery:{
      structuredQuery:{from:[{collectionId:'fires'}],where:filter},
      aggregations:[{count:{},alias:'matching'}],
    },readTime});
    return Number(result.find(row => row.result)?.result.aggregateFields.matching.integerValue ?? 0);
  }

  async function ranking(snapshot) {
    const {readTime,time,fire} = snapshot;
    const week = weekStart(time);
    const weekFilter = currentWeek(week);
    const rankOrder = [by('bound'),by('__name__')];
    // The carry-in score stays in this week even if the previous burn's owner never refuels.
    const carry = rankedPages(and(
      compare('at','GREATER_THAN',timestamp(week - MAX_DURATION)),
      compare('at','LESS_THAN',timestamp(week)),
    ),[by('at'),by('__name__')],readTime);
    const currentTop = rankedPages(weekFilter,rankOrder,readTime,(rows,tail) => {
      const cutoff = scoreRows(rows,week,time)[19]?.score;
      return cutoff > tail.bound;
    });
    const [topCandidates,carryCandidates] = await Promise.all([currentTop,carry]);
    const rows = scoreRows([...topCandidates,...carryCandidates],week,time);
    const leading = rows.slice(0,20).map(row => ({
      ...row,rank:rows.findIndex(candidate => candidate.score === row.score) + 1,
    }));
    const myScore = weeklyHeat(fire,week,time);
    let myRank = leading.find(row => row.id === user.uid)?.rank ?? null;
    if (myScore > 0 && myRank === null) {
      const [guaranteed,mightBeatMe] = await Promise.all([
        count(and(weekFilter,compare('bound','GREATER_THAN',int(myScore + MAX_GAIN))),readTime),
        rankedPages(and(weekFilter,compare('bound','GREATER_THAN',int(myScore)),
          compare('bound','LESS_THAN_OR_EQUAL',int(myScore + MAX_GAIN))),rankOrder,readTime),
      ]);
      const more = scoreRows([...mightBeatMe,...carryCandidates],week,time).filter(row => row.score > myScore).length;
      myRank = guaranteed + more + 1;
    }
    return {week,asOf:time,endsAt:week + WEEK,leading,myScore,myRank};
  }

  return {read,fuel,ranking};
}
