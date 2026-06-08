import { NextRequest, NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@supabase/auth-helpers-nextjs';
import { cookies } from 'next/headers';

export async function GET(request: NextRequest) {
  try {
    const supabase = createRouteHandlerClient({ cookies });
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: config, error } = await supabase
      .from('white_label_configs')
      .select('*')
      .eq('user_id', session.user.id)
      .maybeSingle();

    if (error) {
      console.error('[prop-firm/config/GET] Database error:', error.message);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Default configuration fallback if not set
    const defaultConfig = {
      portal_name: 'Thorix Alpha Portal',
      logo_url: null,
      primary_color: '#00E5FF',
      secondary_color: '#040c14',
      daily_drawdown_limit: 5.0,
      max_drawdown_limit: 10.0,
    };

    return NextResponse.json(config || defaultConfig);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = createRouteHandlerClient({ cookies });
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { portal_name, logo_url, primary_color, secondary_color, daily_drawdown_limit, max_drawdown_limit } = body;

    const { data: config, error } = await supabase
      .from('white_label_configs')
      .upsert({
        user_id: session.user.id,
        portal_name: portal_name || 'Thorix Alpha Portal',
        logo_url: logo_url || null,
        primary_color: primary_color || '#00E5FF',
        secondary_color: secondary_color || '#040c14',
        daily_drawdown_limit: parseFloat(daily_drawdown_limit || 5.0),
        max_drawdown_limit: parseFloat(max_drawdown_limit || 10.0),
      }, { onConflict: 'user_id' })
      .select()
      .single();

    if (error) {
      console.error('[prop-firm/config/POST] Upsert error:', error.message);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, config });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
