/* もじもじポーカー: Firebase ルール・記録の読み書き・進行の当番（仕様 docs/01_spec.md §3・§5・§7）
 * 進行の計算は engine.js、通信の部品は famnet.js。ブラウザでは window.GAME、Node では module.exports。 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const F = isNode ? require('./famnet.js') : root.FAMNET;
  const E = isNode ? require('./engine.js') : root.MJE;
  const ID = 'mojipoker'; // Firebase 上の置き場所 {家族キー}/mojipoker （台帳 games.json の id と同じ）

  /** Firebase ルール（{家族キー}/mojipoker の部分）。共通の道具（ゲーム仕様書/tools/make_rules.cjs）が全ゲーム分にまとめる */
  function rules(fk) {
    const base = fk + '/' + ID;
    const tbl = "root.child('" + base + "/tables/' + $tid";
    const cur = "root.child('" + base + "/current').val() === $tid";
    const open = '!' + tbl + " + '/after').exists()";
    const member = (p) => '(' + tbl + " + '/meta/names/' + " + p + ').exists() || ' + tbl + " + '/join/' + " + p + ').exists())';
    const once = (extra) => '!data.exists() && ' + cur + ' && ' + open + (extra ? ' && ' + extra : '');
    const tNow = "newData.child('t').val() === now";
    const str = (p, max) => "newData.child('" + p + "').isString() && newData.child('" + p + "').val().length <= " + max;
    const optStr = (p, max) => "(!newData.child('" + p + "').exists() || (" + str(p, max) + '))';
    const enumOf = (p, vals) => '(' + vals.map((v) => "newData.child('" + p + "').val() === " + JSON.stringify(v)).join(' || ') + ')';
    const num = (p, lo, hi) => "newData.child('" + p + "').isNumber() && newData.child('" + p + "').val() >= " + lo + " && newData.child('" + p + "').val() <= " + hi;
    const bool = (p) => "newData.child('" + p + "').isBoolean()";
    const pat = (p, re) => "newData.child('" + p + "').isString() && newData.child('" + p + "').val().matches(" + re + ')';
    const rOk = '$r.matches(/^[0-2]$/)'; // ラウンド 0〜2（RTDB の正規表現で | や {n,m} を使わない）
    const M01 = '/^[01][01][01][01][01]$/', M04 = '/^[0-4][0-4][0-4][0-4][0-4]$/';
    const only = (names, extra) => { const o = {}; for (const n of names) o[n] = { '.validate': true }; o.$other = { '.validate': false }; return Object.assign(o, extra || {}); };
    const hTid = "newData.child('tid').val()", hBy = "newData.child('by').val()";
    const hTbl = "root.child('" + base + "/tables/' + " + hTid;
    return {
      presence: { $pid: Object.assign({ '.write': true, '.validate': "newData.hasChildren(['name','lastSeen']) && " + str('name', 12) + " && newData.child('lastSeen').isNumber() && " + optStr('icon', 20) }, only(['name', 'lastSeen', 'icon'])) },
      current: {
        '.write': '!data.exists() || !newData.exists()',
        '.validate': "newData.isString() && root.child('" + base + "/tables/' + newData.val() + '/meta').exists()",
      },
      // 殿堂: 作る（一度だけ）か消すだけ。作るのは current のゲームの参加者の分。名前は tid_r_by（仕様 §5・§7）
      hall: {
        $key: Object.assign({
          '.write': '!data.exists() || !newData.exists()',
          '.validate': "newData.hasChildren(['tid','r','odai','w','ka','name','by','pts','vote','yaku','t']) && " + str('tid', 40) + ' && ' + str('by', 40) +
            ' && (' + [0, 1, 2].map((r) => '($key === ' + hTid + " + '_" + r + "_' + " + hBy + " && newData.child('r').val() === " + r + ')').join(' || ') + ')' +
            " && root.child('" + base + "/current').val() === " + hTid +
            ' && (' + hTbl + " + '/meta/names/' + " + hBy + ').exists() || ' + hTbl + " + '/join/' + " + hBy + ').exists())' +
            ' && ' + num('r', 0, E.N_R - 1) + ' && ' + str('odai', 30) + ' && ' + str('w', 10) + ' && ' + bool('ka') + ' && ' + str('name', 12) +
            ' && ' + num('pts', 0, 50) + ' && ' + num('vote', 0, 30) + ' && ' + str('yaku', 60) + ' && ' + tNow,
        }, only(['tid', 'r', 'odai', 'w', 'ka', 'name', 'by', 'pts', 'vote', 'yaku', 't'])),
      },
      tables: {
        $tid: {
          '.write': '!newData.exists()', // テーブルごと消す（中止・片付け）だけ
          meta: Object.assign({
            '.write': '!data.exists()',
            '.validate': "newData.hasChildren(['players','names','host','seed','odai','ver','createdAt']) && newData.child('players/" + (E.MIN_PLAYERS - 1) + "').exists() && !newData.child('players/" + E.MAX_PLAYERS + "').exists() && newData.child('host').isString() && " +
              "newData.child('players/0').val() === newData.child('host').val() && newData.child('seed').isNumber() && newData.child('seed').val() >= 0 && newData.child('seed').val() <= " + E.SEED_MAX + " && newData.child('ver').isNumber() && newData.child('createdAt').val() === now",
          }, only(['players', 'names', 'icons', 'host', 'seed', 'ver', 'createdAt'], {
            odai: Object.assign({ '.validate': "newData.hasChildren(['0','1','2'])" },
              { 0: { '.validate': 'newData.isNumber() && newData.val() >= 0 && newData.val() < ' + E.ODAI.length }, 1: { '.validate': 'newData.isNumber() && newData.val() >= 0 && newData.val() < ' + E.ODAI.length }, 2: { '.validate': 'newData.isNumber() && newData.val() >= 0 && newData.val() < ' + E.ODAI.length }, $other: { '.validate': false } }),
          })),
          join: {
            $pid: Object.assign({
              '.write': once(),
              '.validate': "newData.hasChildren(['name','t']) && " + str('name', 12) + ' && ' + optStr('icon', 20) + ' && ' + tNow,
            }, only(['name', 'icon', 't'])),
          },
          ex: {
            $r: {
              $k: {
                $pid: Object.assign({
                  '.write': once(rOk + " && $k.matches(/^[01]$/) && " + member('$pid')),
                  '.validate': "newData.hasChildren(['d','t']) && " + pat('d', M01) + ' && ' + tNow,
                }, only(['d', 't'])),
              },
            },
          },
          word: {
            $r: {
              $pid: Object.assign({
                '.write': once(rOk + ' && ' + member('$pid')),
                '.validate': "newData.hasChildren(['o','sm','di','dc','ka','t']) && " + pat('o', M04) + ' && ' + pat('sm', M01) + ' && ' + num('di', -1, E.HAND - 1) +
                  ' && ' + str('dc', 1) + ' && ' + bool('ka') + ' && ' + tNow,
              }, only(['o', 'sm', 'di', 'dc', 'ka', 't'])),
            },
          },
          votes: {
            $r: {
              $pid: Object.assign({
                '.write': once(rOk + ' && ' + member('$pid')),
                '.validate': "newData.hasChildren(['a','t']) && " + str('a', 40) + ' && ' + optStr('b', 40) + ' && ' + tNow,
              }, only(['a', 'b', 't'])),
            },
          },
          stamps: {
            $r: {
              $pid: {
                $n: Object.assign({
                  '.write': once(rOk + ' && $n.matches(/^[12]?[0-9]$/) && ' + member('$pid')),
                  '.validate': "newData.hasChildren(['s','a','t']) && " + num('s', 0, 3) + ' && ' + str('a', 40) + ' && ' + tNow,
                }, only(['s', 'a', 't'])),
              },
            },
          },
          hallVotes: {
            $r: {
              $author: {
                $pid: Object.assign({
                  '.write': once(rOk + ' && $pid !== $author && ' + member('$pid') + ' && ' + member('$author')),
                  '.validate': "newData.hasChildren(['t']) && " + tNow,
                }, only(['t'])),
              },
            },
          },
          // 殿堂を書いた印（D9。duty はこれを見る。ゲーム中に殿堂を消しても書き直さない）
          hallMade: {
            $r: {
              $author: Object.assign({
                '.write': once(rOk + ' && ' + member('$author')),
                '.validate': "newData.hasChildren(['t']) && " + tNow,
              }, only(['t'])),
            },
          },
          log: {
            $n: Object.assign({
              '.write': once('$n.matches(/^a[0-9]+$/)'),
              '.validate': "newData.hasChildren(['p','k','f','t']) && " + tNow + ' && ' + str('p', 40) + ' && ' + enumOf('k', E.KINDS) + ' && ' + str('f', 20),
            }, only(['p', 'k', 'f', 't'])),
          },
          after: Object.assign({
            '.write': '!data.exists() && ' + cur,
            '.validate': "newData.hasChildren(['k','by','t']) && " + tNow + ' && ' + enumOf('k', ['lobby', 'again']) + " && newData.child('by').isString()",
          }, only(['k', 'by', 't'])),
          $other: { '.validate': false },
        },
      },
      $other: { '.validate': false },
    };
  }

  // ---- 木を読む ----
  const arr = (v) => F.asArray(v);
  const byRound = (v) => { const out = {}; if (v && typeof v === 'object') for (const k of Object.keys(v)) if (/^\d+$/.test(k) && v[k]) out[Number(k)] = v[k]; return out; };
  /** DB の tables/{tid} を整える。meta が無ければ null */
  function parseTable(tid, raw) {
    if (!raw || !raw.meta) return null;
    const m = raw.meta;
    const meta = { players: arr(m.players), names: m.names || {}, icons: m.icons || {}, host: m.host, seed: m.seed, odai: arr(m.odai), ver: m.ver, createdAt: m.createdAt };
    const ex = byRound(raw.ex);
    for (const r of Object.keys(ex)) ex[r] = byRound(ex[r]);
    return {
      id: tid, meta, log: F.seq(raw.log, 'a'), ex, word: byRound(raw.word), votes: byRound(raw.votes), join: raw.join || {},
      stamps: byRound(raw.stamps), hallVotes: byRound(raw.hallVotes), hallMade: byRound(raw.hallMade), after: raw.after || null,
    };
  }
  /** 木から今のテーブルと状態。table が null なら待合室 */
  function derive(tree) {
    const tid = tree && tree.current;
    const table = tid && tree.tables ? parseTable(tid, tree.tables[tid]) : null;
    if (!table) return { table: null, st: null, verMismatch: false };
    if (table.meta.ver !== E.ENGINE_VER) return { table, st: null, verMismatch: true };
    return { table, st: E.replay(table.meta, table), verMismatch: false };
  }
  const cut = (s, n) => Array.from(String(s)).slice(0, n).join('');
  const hallKey = (tid, r, pid) => tid + '_' + r + '_' + pid;
  /** 殿堂入りの数がそろった言葉（書いた印 hallMade がまだ無いもの）。[{r, pid}] */
  function hallDue(tree, table, st) {
    const out = [];
    for (let r = 0; r < E.N_R; r++) {
      if (!st.results[r]) continue;
      const hv = table.hallVotes[r] || {}, made = table.hallMade[r] || {};
      for (const p of st.RP[r]) {
        if (made[p]) continue;
        if (E.hallCount(st, r, p, hv[p]) >= E.hallNeed(st.RP[r].length)) out.push({ r, pid: p });
      }
    }
    return out;
  }
  /** 殿堂に残す1件 */
  function hallEntry(table, st, r, pid) {
    const w = st.words[r][pid], res = st.results[r][pid];
    return {
      tid: table.id, r, odai: cut(st.odai[r], 30), w: w.chars.join(''), ka: !!w.w.ka, name: cut(st.names[pid] || '？', 12), by: pid,
      pts: res.pts, vote: res.vote, yaku: cut(E.yakuNames(res.yaku).join('・'), 60), t: F.SERVER_TIME,
    };
  }

  // ---- 書く（拒否＝他の人が先に書いた・締め切り後 → false） ----
  const tryPut = async (db, path, v) => { try { await db.put(path, v); return true; } catch (e) { return F.ignoreDenied(e); } };
  const T_ = (tid) => 'tables/' + tid;
  const Actions = {
    presence(db, pid, name, icon) {
      const v = { name: String(name).slice(0, 12), lastSeen: F.SERVER_TIME };
      if (icon) v.icon = String(icon).slice(0, 20);
      return db.put('presence/' + pid, v);
    },
    /**
     * はじめる。online: 参加者 [{pid,name,icon}]（並びのまま）。host: 1ラウンド目の親（押した人）。rnd: 乱数。now: サーバー時刻
     * 戻り値: tid（自分が始めた）/ false（先に始められた）
     */
    async start(db, tree, online, host, rnd, now) {
      const n = online.length;
      if (n < E.MIN_PLAYERS || n > E.MAX_PLAYERS) throw new Error(E.MIN_PLAYERS + '〜' + E.MAX_PLAYERS + '人で遊べます（いま' + n + '人）');
      const cur = tree && tree.current;
      for (const [old, tv] of Object.entries((tree && tree.tables) || {})) {
        const made = tv && tv.meta && typeof tv.meta.createdAt === 'number' ? tv.meta.createdAt : 0;
        if (old !== cur && (now == null || made < now - 60000)) await db.remove(T_(old)).catch(F.ignoreDenied);
      }
      const names = {}, icons = {};
      for (const p of online) { names[p.pid] = String(p.name).slice(0, 12); if (p.icon) icons[p.pid] = p.icon; }
      const h = online.some((p) => p.pid === host) ? host : online[0].pid;
      const players = [h].concat(online.map((p) => p.pid).filter((p) => p !== h)); // はじめた人が先頭（仕様 §3）
      const s = E.drawStart(rnd);
      const meta = { players, names, icons, host: h, seed: s.seed, odai: s.odai, ver: E.ENGINE_VER, createdAt: F.SERVER_TIME };
      const tid = F.newId();
      await db.put(T_(tid) + '/meta', meta);
      let ok = false;
      try { await db.put('current', tid); ok = true; } catch (e) { F.ignoreDenied(e); }
      if (!ok) {
        try {
          const c2 = await db.get('current');
          if (c2 && c2 !== tid && !(await db.get(T_(c2) + '/meta'))) { await db.remove('current'); await db.put('current', tid); ok = true; }
        } catch (e) { F.ignoreDenied(e); }
      }
      if (!ok) { await db.remove(T_(tid)).catch(F.ignoreDenied); return false; }
      return tid;
    },
    join: (db, tid, pid, name, icon) => tryPut(db, T_(tid) + '/join/' + pid, Object.assign({ name: cut(name, 12), t: F.SERVER_TIME }, icon ? { icon: cut(icon, 20) } : {})),
    /** 交換（一度だけ）。d: 捨てる位置の '0'/'1' 5文字 */
    exchange: (db, tid, r, k, pid, d) => tryPut(db, T_(tid) + '/ex/' + r + '/' + k + '/' + pid, { d, t: F.SERVER_TIME }),
    /** 言葉（一度だけ）。w: {o:'01234', sm:'00000', di, dc, ka} */
    word: (db, tid, r, pid, w) => tryPut(db, T_(tid) + '/word/' + r + '/' + pid, { o: w.o, sm: w.sm, di: w.di, dc: w.dc || '', ka: !!w.ka, t: F.SERVER_TIME }),
    vote: (db, tid, r, pid, a, b) => tryPut(db, T_(tid) + '/votes/' + r + '/' + pid, Object.assign({ a, t: F.SERVER_TIME }, b ? { b } : {})),
    stamp: (db, tid, r, pid, n, s, a) => tryPut(db, T_(tid) + '/stamps/' + r + '/' + pid + '/' + n, { s, a, t: F.SERVER_TIME }),
    hallVote: (db, tid, r, author, pid) => tryPut(db, T_(tid) + '/hallVotes/' + r + '/' + author + '/' + pid, { t: F.SERVER_TIME }),
    /** 記録（next・to）を n 番に書く */
    act: (db, tid, n, a) => tryPut(db, T_(tid) + '/log/a' + n, { p: a.p, k: a.k, f: a.f, t: F.SERVER_TIME }),
    /** 殿堂を1件書き、続けて書いた印。殿堂がもう有れば（拒否）印だけ。戻り値: 印を書けたか */
    async writeHall(db, table, st, r, pid) {
      await tryPut(db, 'hall/' + hallKey(table.id, r, pid), hallEntry(table, st, r, pid));
      return tryPut(db, T_(table.id) + '/hallMade/' + r + '/' + pid, { t: F.SERVER_TIME });
    },
    removeHall: (db, key) => db.remove('hall/' + key),
    /**
     * 最終結果のあと: k='lobby'／'again'。殿堂の書き残しを先に書いてから、after を先に書けた1人だけが実行。
     * もう一度は待合室に見えている人と押した人で（online の並び。D15）。親は押した人
     */
    async after(db, tree, table, st, k, pid, online, rnd, now) {
      // 人数がそろわない「もう一度」は after を書かない（全員の最終結果を消さず、押した人に知らせるだけ。D15）
      if (k === 'again' && (online.length < E.MIN_PLAYERS || online.length > E.MAX_PLAYERS)) return 'count';
      for (const x of hallDue(tree, table, st)) await Actions.writeHall(db, table, st, x.r, x.pid);
      if (!(await tryPut(db, T_(table.id) + '/after', { k, by: pid, t: F.SERVER_TIME }))) return false;
      if ((await db.get('current')) === table.id) await db.remove('current');
      if (k === 'lobby') return 'lobby';
      const r = await Actions.start(db, Object.assign({}, tree, { current: null }), online, pid, rnd, now);
      return r === false ? 'nostart' : r; // after は書けたが、次のゲームは他の人が先にはじめた
    },
    async cleanup(db, tid) {
      if ((await db.get('current')) !== tid) return false;
      await db.remove('current').catch(F.ignoreDenied);
      return true;
    },
    async abort(db, tid) {
      if ((await db.get('current')) !== tid) return false;
      await db.remove('current').catch(F.ignoreDenied);
      await db.remove(T_(tid)).catch(F.ignoreDenied);
      return true;
    },
  };

  /**
   * この端末が今書くべき進行の記録（誰が書いてもよい）。now はサーバー時刻
   * { kind:'to', n, f } / { kind:'hall', r, pid } / { kind:'cleanup' } / null
   */
  const TO_GRACE = 1500, AFTER_STALL = 8000;
  function duty(tree, table, st, now) {
    if (!table || !st || st.stopped) return null;
    if (table.after) return typeof table.after.t === 'number' && now >= table.after.t + AFTER_STALL ? { kind: 'cleanup' } : null;
    const due = hallDue(tree, table, st);
    if (due.length) return { kind: 'hall', r: due[0].r, pid: due[0].pid };
    if (st.deadline != null && now >= st.deadline + TO_GRACE) return { kind: 'to', n: table.log.length, f: st.mark };
    return null;
  }

  const api = { ID, TO_GRACE, AFTER_STALL, rules, parseTable, derive, hallKey, hallDue, hallEntry, Actions, duty };
  if (isNode) module.exports = api;
  else root.GAME = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
