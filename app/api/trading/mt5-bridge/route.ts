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

    const body = await request.json();
    const { action, symbol, volume, sl, tp } = body;

    if (!action || !symbol || !volume) {
      return NextResponse.json({ error: 'Invalid parameters. Required: { action, symbol, volume }' }, { status: 400 });
    }

    // Mock MT5 REST Gateway Execution
    const positionId = Math.floor(10000000 + Math.random() * 90000000);
    const mockResponse = {
      success: true,
      ticket: positionId,
      symbol,
      volume,
      action: action.toUpperCase(),
      sl: sl || 0,
      tp: tp || 0,
      message: `MT5 position ${positionId} opened successfully on Deriv-Server.`,
      timestamp: new Date().toISOString()
    };

    return NextResponse.json(mockResponse);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
