import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';

const port = Number(process.env.PAYMENT_VERIFICATION_LOCAL_PG_PORT);
test('manual verification preserves a concurrent confirmed payment', { skip: !port && 'Use an empty local PostgreSQL cluster' }, async () => {
  const pool = new Pool({ host: '127.0.0.1', port, database: 'postgres', user: 'wa_local_admin', max: 3 });
  const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const other = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  let admin;
  let couple;
  try {
    // The test deliberately refuses to use an already initialized cluster.
    await pool.query(`
      create role authenticated nologin;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('audit.user_id', true), '')::uuid
      $$;
      create table public.weddings (id uuid primary key, owner_id uuid not null, payment_status text not null);
      insert into public.weddings values ('${id}', '${owner}', 'unpaid');
    `);
    const migration = await readFile(new URL('../supabase/fix_payment_verification_race.sql', import.meta.url), 'utf8');
    await pool.query(migration);
    await pool.query(migration);
    admin = await pool.connect();
    couple = await pool.connect();
    await couple.query("select set_config('audit.user_id', $1, false)", [other]);
    await assert.rejects(couple.query('select request_payment_verification($1)', [id]), /access denied/);
    await couple.query("select set_config('audit.user_id', $1, false)", [owner]);
    const first = await couple.query('select request_payment_verification($1) as result', [id]);
    assert.equal(first.rows[0].result.payment_status, 'manual_pending');
    await admin.query('begin');
    await admin.query("update weddings set payment_status = 'paid' where id = $1", [id]);
    let completed = false;
    const pending = couple.query('select request_payment_verification($1) as result', [id])
      .then(result => { completed = true; return result; });
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(completed, false);
    await admin.query('commit');
    const observed = await pending;
    assert.equal(observed.rows[0].result.payment_status, 'paid');
    assert.equal((await pool.query('select payment_status from weddings where id = $1', [id])).rows[0].payment_status, 'paid');
  } finally {
    if (admin) { await admin.query('rollback').catch(() => {}); admin.release(); }
    couple?.release();
    await pool.end();
  }
});
