import {
  collection, connectFirestoreEmulator, documentId, getFirestore, limit, onSnapshot, orderBy,
  query, Timestamp, where,
} from 'firebase/firestore';
import { MAX_DURATION } from './game.js';

let database;
function toRow(doc) {
  const data = doc.data();
  const watch = data.watch ? {...data.watch,time:data.watch.time.toMillis()} : undefined;
  return {...data,id:doc.id,at:data.at.toMillis(),watch};
}

export function watchRanks(app,emulator,week,receive,fail) {
  if (!database) {
    database = getFirestore(app);
    if (emulator) connectFirestoreEmulator(database,'localhost',8093);
  }
  const fires = collection(database,'fires');
  const pageSize = 24;
  let pageLimit = pageSize;
  let topRows = null;
  let carryRows = null;
  let topStop;

  function notify() {
    if (!topRows || !carryRows) return;
    const rows = new Map(carryRows.map(row => [row.id,row]));
    for (const row of topRows) rows.set(row.id,row);
    receive([...rows.values()],topRows.length === pageLimit ? topRows.at(-1).bound : null);
  }

  function subscribeTop() {
    topStop?.();
    topRows = null;
    topStop = onSnapshot(query(fires,where('week','==',week),orderBy('bound','desc'),
      orderBy(documentId(),'desc'),limit(pageLimit)),result => {
      topRows = result.docs.map(toRow);
      notify();
    },fail);
  }

  const carryStop = onSnapshot(query(fires,
    where('at','>',Timestamp.fromMillis(week - MAX_DURATION)),where('at','<',Timestamp.fromMillis(week)),
  ),result => {
    carryRows = result.docs.map(toRow);
    notify();
  },fail);
  subscribeTop();
  return {
    expand() {
      if (!topRows) return;
      pageLimit += pageSize;
      subscribeTop();
    },
    stop() {
      topStop?.();
      carryStop();
    },
  };
}
