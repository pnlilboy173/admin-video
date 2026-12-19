require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const { Pool } = require('pg');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const DATABASE_URL = process.env.DATABASE_URL;

let supabase = null;
if (SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY) {
  supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
}

let pgPool = null;
if (DATABASE_URL) {
  pgPool = new Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 8000,
  });
}

async function checkSupabaseConnection() {
  const result = {
    configured: Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY),
    url: SUPABASE_URL || null,
    rest_api: { ok: false, status: null, error: null },
    postgres: { ok: false, error: null },
  };

  if (SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY) {
    try {
      const resp = await fetch(`${SUPABASE_URL}/rest/v1/`, {
        headers: {
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
        },
      });
      result.rest_api.status = resp.status;
      result.rest_api.ok = resp.status < 500;
    } catch (err) {
      result.rest_api.error = err.message;
    }
  }

  if (pgPool) {
    try {
      const client = await pgPool.connect();
      await client.query('SELECT 1 AS ok');
      client.release();
      result.postgres.ok = true;
    } catch (err) {
      result.postgres.error = err.message;
    }
  }

  return result;
}

module.exports = { supabase, pgPool, checkSupabaseConnection };
