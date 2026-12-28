import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// This fixture is linked only into an isolated local runtime. It advances real
// simulated public combat with two controlled inputs, then repeats the result
// submission to exercise exactly-once persistence under network retries.
const fixture = `
import game,{MatchRoom as Room} from './src/worker.mjs';
import {createMatch,advanceFrame as advance,addPlayer} from './src/sim.mjs';
export default {
  fetch(r,env){
    if(new URL(r.url).pathname==='/test-round') return env.MATCH.getByName('qa-match').fetch(r);
    return game.fetch(r,env);
  }
};
export class MatchRoom extends Room {
  async fetch(r) {
    if(new URL(r.url).pathname!=='/test-round')return super.fetch(r);
    const {tokens,kind}=await r.json();
    const m=this.match=createMatch('harbor','team',0,'engagement');
    this.capacity=10;
    this.publicRoom=kind!=='private';
    m.voiceScope='team';
    const peers=tokens.map((device,index)=>{
      const peer={id:crypto.randomUUID(),server:{send(){},close(){}},tokens:125,stamp:Date.now()};
      this.connections.set(peer.id,peer);
      this.join(peer,{name:'PRIVATE NAME',device,weapon:'VELA'},Date.now());
      return peer;
    });
    const [a,b]=peers.map(p=>m.players.get(p.id));
    for(let i=0;i<50 && this.publicRoom && !peers.every(p=>p.seat.device);i++) await new Promise(res=>setTimeout(res,5));
    this.pending=null;
    const results=[];
    for(let round=1;round<=(kind==='rank'?2:1);round++){
      while(m.finished)advance(m);
      m.time=kind==='short'?8:21;
      for(const p of [a,b])Object.assign(p,{x:0,z:p===a?2:-2,yaw:0});
      if(kind==='bot'){m.players.delete(b.id);addPlayer(m,b.id,'Practice','VELA',true,1);}
      for(let i=0;i<660 && !m.finished;i++) {
        if (i%30===0 || i>=601 && i<=626){
          for (const peer of peers) {
            const shooter=peer===peers[0];
            const input={type:'input',seq:round*1000+i,aim:true,yaw:(shooter?0:Math.PI)+(i<600&&i%60===0?.06:0),pitch:shooter?-.09:0,fire:shooter&&i>=601,reload:true};
            // Aiming through the opening is deliberate. Avoid reloading once the short burst begins.
            if(i>=600)input.reload=false;
            await this.message(peer,JSON.stringify(input));

          }
        }
        advance(m);
        if(this.publicRoom)this.trackStandings();
      }
      results.push([a.kills,b.deaths,m.round]);
      if(this.pending)await this.pending;
    }
    for(const peer of peers)this.remove(peer,true);
    return Response.json({results,reset:!this.match});
  }
  submitStandings(body) {
    return this.pending=Promise.all([super.submitStandings(body),super.submitStandings(body)]);
  }
}`;
test('server combat reaches SQLite standings exactly once, survives restart, excludes unranked rooms and duplicate devices', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cow-leaderboard-'));
  const out = await build({
    stdin: { contents: fixture, resolveDir: process.cwd() },
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    bundle: true,
    write: false,
    external: ['cloudflare:workers'],
  });
  const start = () =>
    new Miniflare(
      convertV4MiniflareOptions({
        name: 'qa-scores',
        script: out.outputFiles[0].text,
        modules: true,
        port: 0,
        host: '127.0.0.1',
        compatibilityDate: '2026-12-27',
        durableObjects: { MATCH: { className: 'MatchRoom', useSQLite: true } },
        resourcePersistencePath: dir,
      }),
    );
  let mf = start();
  const one = crypto.randomUUID(),
    two = crypto.randomUUID();
  const payload = async (r) => {
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  };
  const board = async (device) =>
    payload(
      await mf.dispatchFetch('http://localhost/api/standings', {
        method: 'POST',
        headers: { 'x-cow-device': device },
        body: JSON.stringify({ kills: 1e5, win: 1, device }),
      }),
    );
  const play = async (kind, tokens = [one, two]) =>
    payload(
      await mf.dispatchFetch('http://localhost/test-round', {
        method: 'POST',
        body: JSON.stringify({ kind, tokens }),
      }),
    );
  try {
    assert.deepEqual((await board(one)).board, []);
    await play('private');
    await play('short');
    await play('duplicate', [one, one]);
    await play('bot');
    assert.deepEqual((await board(one)).board, []);
    assert.deepEqual(await play('rank'), {
      results: [
        [1, 1, 1],
        [1, 1, 2],
      ],
      reset: true,
    });
    const data = await board(one);
    assert.equal(data.board.length, 2);
    assert.equal(data.career.kills, 2);
    assert.equal(data.career.games, 2);
    assert.equal(data.career.wins, 2);
    assert.equal(data.career.position, 1);
    assert.equal((await board(two)).career.deaths, 2);
    assert.ok(!JSON.stringify(data).includes('PRIVATE NAME'));
    assert.ok(!JSON.stringify(data).includes(one));
    await mf.dispose();
    mf = start();
    assert.deepEqual(await board(one), data);
  } finally {
    await mf.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});
