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

    const { plan, method } = await request.json(); // plan: 'PRO', method: 'crypto' | 'momo'
    if (!plan) {
      return NextResponse.json({ error: 'Plan type is required' }, { status: 400 });
    }

    const txId = 'TX-' + Math.random().toString(36).substring(2, 11).toUpperCase();

    // Mock successful payment - update profile to PRO tier
    const expiryDate = new Date();
    expiryDate.setMonth(expiryDate.getMonth() + 1); // 1 month validity

    const { error } = await supabase
      .from('profiles')
      .update({
        subscription_tier: plan.toUpperCase(),
        subscription_expiry: expiryDate.toISOString(),
      })
      .eq('user_id', session.user.id);

    if (error) {
      console.error('[checkout/POST] Billing update error:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      transactionId: txId,
      tier: plan.toUpperCase(),
      expiresAt: expiryDate.toISOString(),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
