import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { apiKey, symbol, action, entry, sl, tp } = body;

    if (!apiKey) {
      return NextResponse.json({ error: 'Webhook API key is required' }, { status: 401 });
    }

    if (!symbol || !action) {
      return NextResponse.json({ error: 'Invalid parameters. Required: { symbol, action }' }, { status: 400 });
    }

    // Authenticate webhook sender via custom profile api_key (linked to user_id)
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('user_id')
      .eq('user_id', apiKey)
      .maybeSingle();

    if (profileError || !profile) {
      return NextResponse.json({ error: 'Invalid Webhook API key' }, { status: 403 });
    }

    // Create a signal in Supabase representing the external webhook trigger
    const { data: insertedSignal, error: insertError } = await supabase
      .from('signals')
      .insert({
        user_id: profile.user_id,
        strategy: 'EXTERNAL_WEBHOOK',
        instrument: symbol,
        timeframe: '1m',
        type: action.toUpperCase(),
        entry: parseFloat(entry || 0),
        tp: parseFloat(tp || 0),
        sl: parseFloat(sl || 0),
        rr_ratio: parseFloat(tp || 0) && parseFloat(sl || 0) ? Math.abs(parseFloat(tp) - parseFloat(entry)) / Math.abs(parseFloat(entry) - parseFloat(sl)) : 1.5,
        confluence_score: 95,
        status: 'PENDING',
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (insertError) {
      console.error('[webhook/POST] Signal creation failure:', insertError.message);
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      signalId: insertedSignal.id,
      message: `External webhook trade executed successfully for user ${profile.user_id}.`
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
