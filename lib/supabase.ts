import { createClientComponentClient } from '@supabase/auth-helpers-nextjs';

/**
 * Helper to safely extract Supabase environment variables on the client.
 * If they are not set, are placeholders, or are not valid URLs, it returns valid syntax fallbacks
 * to prevent initialization errors during static site generation / compilation.
 */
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
 * Creates a Supabase client for use in Client Components.
 * Falls back to dummy configuration to prevent runtime crashes during Next.js build prerendering.
 */
export function createClient() {
  const { supabaseUrl, supabaseKey } = getSafeEnv();
  return createClientComponentClient({
    supabaseUrl,
    supabaseKey,
  });
}
