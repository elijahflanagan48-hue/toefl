// Several reads in one request, and closed tasks that must stay closed.
export async function batchTests({ call, ok, T, S }) {
  console.log('\n— batch reads');
  const paths = ['/me', '/me/summary', '/me/assignments', '/me/submissions', '/me/stats?section=R'];
  const r = await call('POST', '/batch', { token: S, json: { get: paths } });
  const alone = []; for (const p of paths) alone.push((await call('GET', p, { token: S })).data);
  ok(r.status === 200 && JSON.stringify(r.data.results.map(x => x.data)) === JSON.stringify(alone), 'same answers as one by one');
  const m = (await call('POST', '/batch', { token: S, json: { get: ['/me', '/teacher/students', '/nope', '/attempts/999999'] } })).data.results.map(x => x.status);
  ok(JSON.stringify(m) === '[200,403,404,404]', 'each read keeps its own rights and errors', JSON.stringify(m));
  ok((await call('POST', '/batch', { json: { get: ['/me'] } })).data.results[0].status === 401, 'no sign-in, no data');
  ok((await call('POST', '/batch', { token: S, json: { get: Array(13).fill('/me') } })).status === 400 && (await call('POST', '/batch', { token: S, json: { get: ['https://x.io'] } })).status === 400, 'bad lists are refused');

  const id = 'T-CLOSED-1', body = { text: 'x', qs: [{ type: 'Factual', stem: 's', options: ['a', 'b', 'c', 'd'] }] };
  await call('POST', '/teacher/items', { token: T, json: { items: [{ id, section: 'R', task: 'rdl', level: 'B', status: 'pretest', body, key: [1], qtypes: ['Factual'], explain: ['e'] }] } });
  ok((await call('GET', '/items/' + id, { token: S })).status === 404 && (await call('POST', `/items/${id}/check`, { token: S, json: { q: 0, answer: 0 } })).status === 404, 'a student cannot read a mock task or its key by id');
  ok((await call('GET', '/items/' + id, { token: T })).status === 200, 'the teacher can');
  const has = async () => (await call('GET', '/me/mistakes?section=R', { token: S })).data.items.some(x => x.item_id === id);
  const a = (await call('POST', '/attempts', { token: S, json: { kind: 'practice', mode: 'timed', section: 'R' } })).data.id;
  await call('POST', `/attempts/${a}/responses`, { token: S, json: { responses: [{ item_id: id, q: 0, answer: 0 }] } });
  await call('POST', `/attempts/${a}/finish`, { token: S });
  ok(!(await has()), 'a mistake in a mock task is not offered for repeating');
  await call('PATCH', '/teacher/items/' + id, { token: T, json: { status: 'active' } });
  ok(await has(), 'once the task is open, it is');
  await call('PATCH', '/teacher/items/' + id, { token: T, json: { status: 'retired' } });
  ok(!(await has()), 'a withdrawn task leaves the mistakes');
}
