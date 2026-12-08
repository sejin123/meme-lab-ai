const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const policyNumber = (value, min, max) => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : 0;
};
export function limits(env) {
  return {
    daily: policyNumber(env.GLOBAL_DAILY_LIMIT, 1, 10000),
    userDaily: policyNumber(env.CLIENT_DAILY_LIMIT ?? 5, 1, 100),
    minute: policyNumber(env.GLOBAL_MINUTE_LIMIT ?? 2, 1, 60),
    gap: policyNumber(env.MIN_INTERVAL_SECONDS ?? 5, 5, 3600) * 1000,
  };
}
export function quotaDay(now) {
  return dayFormatter.format(new Date(now));
}
export function reserve(storage, env, actor, requestId, now = Date.now()) {
  const { daily, userDaily, minute, gap } = limits(env);
  const day = quotaDay(now);
  const sql = storage.sql;
  // All reads and the reservation complete synchronously in the same transaction
  // on the one globally named object, before an upstream request is made.
  return storage.transactionSync(() => {
    sql.exec('DELETE FROM requests WHERE day <> ? AND arrived <= ?', day, now - Math.max(60_000, gap));
    const [state] = [
      ...sql.exec(
        `SELECT COUNT(CASE WHEN day=? THEN 1 END) AS today,
      COUNT(CASE WHEN arrived>? THEN 1 END) AS recent,
      COUNT(CASE WHEN day=? AND actor=? THEN 1 END) AS personal,
      MAX(CASE WHEN actor=? THEN arrived END) AS last,
      COUNT(CASE WHEN day=? AND actor=? AND request_id=? THEN 1 END) AS duplicate
      FROM requests`,
        day,
        now - 60_000,
        day,
        actor,
        actor,
        day,
        actor,
        requestId,
      ),
    ];
    if (!daily || !userDaily || !minute || !gap) return 'AI 무료 사용량 설정을 확인해 주세요.';
    if (state.duplicate) return '같은 요청을 이미 접수했습니다.';
    if (state.today >= daily) return '서비스의 오늘 무료 생성 횟수를 모두 사용했습니다.';
    if (state.personal >= userDaily) return '이 연결의 오늘 무료 생성 횟수를 모두 사용했습니다.';
    if (state.recent >= minute) return '분당 생성 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.';
    if (state.last !== null && state.last > now - gap) return '연속 생성은 잠시 후 다시 시도해 주세요.';
    sql.exec(
      'INSERT INTO requests(day,actor,request_id,arrived) VALUES (?,?,?,?)',
      day,
      actor,
      requestId,
      now,
    );
    return null;
  });
}

export function reserveScene(storage, env, now = Date.now()) {
  const max = policyNumber(env.SCENE_DAILY_LIMIT, 1, 100);
  if (!max) return false;
  const day = new Date(now).toISOString().slice(0, 10);
  // This single SQLite statement also rolls over the shared allowance at midnight UTC.
  const rows = storage.sql.exec(
    `INSERT INTO scene_daily(id, day, total) VALUES(1, ?, 1)
     ON CONFLICT(id) DO UPDATE SET day=excluded.day,
       total=CASE WHEN day=excluded.day THEN total+1 ELSE 1 END
     WHERE day<>excluded.day OR total<?
     RETURNING total`,
    day, max,
  );
  return Array.from(rows).length === 1;
}

// A plain fetch-based Durable Object keeps its public Worker interface separate.
export class Quota {
  constructor(state, env) {
    this.storage = state.storage;
    this.env = env;
    state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS requests
      (day TEXT NOT NULL,actor TEXT NOT NULL,request_id TEXT NOT NULL,arrived INTEGER NOT NULL,
       PRIMARY KEY(day,actor,request_id))`);
    state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS scene_daily
      (id INTEGER PRIMARY KEY CHECK(id=1), day TEXT NOT NULL, total INTEGER NOT NULL)`);
  }
  async fetch(request) {
    if (new URL(request.url).pathname === '/scene') {
      return new Response(null, { status: reserveScene(this.storage, this.env) ? 204 : 429 });
    }
    const { actor, requestId } = await request.json();
    const error = reserve(this.storage, this.env, actor, requestId);
    // Schedule one purge even when no one uses the service tomorrow.
    if (!error && (await this.storage.getAlarm()) === null) {
      await this.storage.setAlarm(Date.now() + 26 * 60 * 60 * 1000);
    }
    return Response.json({ error }, { status: error ? 429 : 200 });
  }
  async alarm() {
    const cutoff = Date.now() - 26 * 60 * 60 * 1000;
    this.storage.sql.exec('DELETE FROM requests WHERE arrived <= ?', cutoff);
    const [row] = [...this.storage.sql.exec('SELECT MIN(arrived) AS first FROM requests')];
    if (row.first !== null) await this.storage.setAlarm(row.first + 26 * 60 * 60 * 1000 + 1);
  }
}

export async function anonymousActor(ip, key) {
  const encoder = new TextEncoder();
  const hmac = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = await crypto.subtle.sign('HMAC', hmac, encoder.encode('meme-lab/quota/' + ip));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
