import { createServerComponentClient, createMiddlewareClient } from '@supabase/auth-helpers-nextjs';
import { cookies } from 'next/headers';
import type { NextRequest, NextResponse } from 'next/server';

function getSafeEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const isValidUrl = !!url && (url.startsWith('http://') || url.startsWith('https://'));
  const isValidKey = !!key && key !== 'your_supabase_anon_key_here';

  return {
    supabaseUrl: isValidUrl ? url : 'https://placeholder.supabase.co',
    supabaseKey: isValidKey ? key : 'placeholder-anon-key',
  };
}

/**
 * Creates a Supabase client for use in Server Components, Route Handlers,
 * and Server Actions.
 */
export function createServerClient() {
  const cookieStore = cookies();
  const { supabaseUrl, supabaseKey } = getSafeEnv();
  return createServerComponentClient(
    { cookies: () => cookieStore },
    { supabaseUrl, supabaseKey }
  );
}

/**
 * Creates a Supabase client for Next.js Middleware.
 */
export function createSafeMiddlewareClient(req: NextRequest, res: NextResponse) {
  const { supabaseUrl, supabaseKey } = getSafeEnv();
  return createMiddlewareClient(
    { req, res },
    { supabaseUrl, supabaseKey }
  );
}
