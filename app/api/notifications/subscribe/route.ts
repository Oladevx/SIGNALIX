import { NextRequest, NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@supabase/auth-helpers-nextjs';
import { cookies } from 'next/headers';

export async function POST(request: NextRequest) {
  try {
    const supabase = createRouteHandlerClient({ cookies });
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { subscription } = await request.json();
    if (!subscription) {
      return NextResponse.json({ error: 'Subscription object required' }, { status: 400 });
    }

    // Store the subscription in the profiles table under push_subscription column
    const { error } = await supabase
      .from('profiles')
      .update({ push_subscription: subscription })
      .eq('user_id', session.user.id);

    if (error) {
      console.error('[subscribe/POST] Database update error:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
