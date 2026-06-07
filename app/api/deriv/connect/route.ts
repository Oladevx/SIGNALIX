import { NextRequest, NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@supabase/auth-helpers-nextjs';
import { cookies } from 'next/headers';

export async function POST(request: NextRequest) {
  try {
    const supabase = createRouteHandlerClient({ cookies });

    // 1. Authenticate user session
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized. Please sign in to connect to Deriv.' },
        { status: 401 }
      );
    }

    // 2. Extract token from request body or database
    let token = '';
    try {
      const body = await request.json();
      token = body.token || '';
    } catch {
      // Body might be empty, fallback to DB
    }

    if (!token) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('deriv_token')
        .eq('user_id', session.user.id)
        .maybeSingle();

      token = profile?.deriv_token || '';
    }

    if (!token) {
      return NextResponse.json(
        { error: 'Deriv API Token is missing. Please save your API token first.' },
        { status: 400 }
      );
    }

    // 3. Call Deriv REST API to get accounts
    const appId = process.env.DERIV_APP_ID || '1089';
    const accountsResponse = await fetch('https://api.derivws.com/trading/v1/options/accounts', {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Deriv-App-ID': appId,
      },
    });

    const accountsData = await accountsResponse.json();

    if (!accountsResponse.ok) {
      console.error('[Deriv Accounts Error]', accountsData);
      return NextResponse.json(
        { error: accountsData.errors?.[0]?.message || 'Failed to retrieve trading accounts from Deriv.' },
        { status: accountsResponse.status }
      );
    }

    const accounts = accountsData.data || accountsData.accounts || (Array.isArray(accountsData) ? accountsData : []);

    if (accounts.length === 0) {
      return NextResponse.json(
        { error: 'No active options trading accounts found for this token.' },
        { status: 404 }
      );
    }

    // Pick first demo/virtual account, or fallback to first available
    const account = accounts.find((a: any) => {
      const idStr = String(a.id || a.loginid || '').toUpperCase();
      return String(a.type).toLowerCase() === 'demo' || idStr.startsWith('VR') || idStr.startsWith('VT');
    }) || accounts[0];

    const accountId = account.id || account.loginid;

    if (!accountId) {
      return NextResponse.json(
        { error: 'Could not determine account ID from Deriv response.' },
        { status: 500 }
      );
    }

    // 4. Request OTP for this account
    const otpResponse = await fetch(`https://api.derivws.com/trading/v1/options/accounts/${accountId}/otp`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Deriv-App-ID': appId,
      },
    });

    const otpData = await otpResponse.json();

    if (!otpResponse.ok) {
      console.error('[Deriv OTP Error]', otpData);
      return NextResponse.json(
        { error: otpData.errors?.[0]?.message || 'Failed to generate connection OTP from Deriv.' },
        { status: otpResponse.status }
      );
    }

    const websocketUrl = otpData.data?.url || otpData.websocket_url || otpData.url;

    if (!websocketUrl) {
      return NextResponse.json(
        { error: 'Deriv did not return a valid WebSocket URL.' },
        { status: 500 }
      );
    }

    // 5. Success
    return NextResponse.json({
      websocket_url: websocketUrl,
      account: {
        id: accountId,
        type: account.type || (String(accountId).toUpperCase().startsWith('VR') ? 'demo' : 'real'),
        currency: account.currency || 'USD',
        balance: account.balance !== undefined ? Number(account.balance) : null,
      },
    });

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('[deriv/connect/POST] Unhandled error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
