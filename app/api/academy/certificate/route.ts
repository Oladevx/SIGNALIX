import { NextRequest, NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@supabase/auth-helpers-nextjs';
import { cookies } from 'next/headers';
import crypto from 'crypto';

// Path definitions and their required lesson IDs
const PATH_REQUIREMENTS: Record<string, string[]> = {
  smc: ['1.1', '1.2', '1.3'],
  synthetics: ['2.1', '2.2'],
  risk_mgmt: ['3.1', '3.2']
};

// POST /api/academy/certificate
// Generates a verified certificate of completion for a specific learning path
export async function POST(request: NextRequest) {
  try {
    const supabase = createRouteHandlerClient({ cookies });

    // 1. Auth Check
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized. Please sign in to claim certificates.' },
        { status: 401 }
      );
    }

    // 2. Parse and Validate Request
    const body = await request.json();
    const { path_id } = body;

    if (!path_id || !PATH_REQUIREMENTS[path_id]) {
      return NextResponse.json(
        { error: `Invalid path_id. Choose one of: ${Object.keys(PATH_REQUIREMENTS).join(', ')}` },
        { status: 400 }
      );
    }

    // 3. Check existing certificate
    const { data: existing } = await supabase
      .from('academy_certificates')
      .select('verification_hash, completed_at')
      .eq('user_id', session.user.id)
      .eq('path_id', path_id)
      .maybeSingle();

    if (existing) {
      return NextResponse.json({
        verified: true,
        hash: existing.verification_hash,
        completed_at: existing.completed_at
      });
    }

    // 4. Retrieve progress to verify lessons completed
    const { data: progress, error: progressError } = await supabase
      .from('academy_progress')
      .select('completed_lessons')
      .eq('user_id', session.user.id)
      .maybeSingle();

    if (progressError || !progress) {
      return NextResponse.json(
        { error: 'Could not retrieve your learning progress. Complete a lesson first.' },
        { status: 400 }
      );
    }

    const completed = progress.completed_lessons || [];
    const required = PATH_REQUIREMENTS[path_id];
    const hasFinishedAll = required.every(lessonId => completed.includes(lessonId));

    if (!hasFinishedAll) {
      return NextResponse.json(
        { error: `You have not completed all required lessons for this path. Required: ${required.join(', ')}` },
        { status: 400 }
      );
    }

    // 5. Generate Cryptographic Hash
    const dateStr = new Date().toISOString();
    const rawString = `${session.user.id}:${path_id}:${dateStr}`;
    const verification_hash = crypto.createHash('sha256').update(rawString).digest('hex');

    // 6. Insert new certificate
    const { data: newCert, error: insertError } = await supabase
      .from('academy_certificates')
      .insert({
        user_id: session.user.id,
        path_id,
        verification_hash
      })
      .select('verification_hash, completed_at')
      .single();

    if (insertError) {
      console.error('[API/Certificate/POST] DB insert error:', insertError);
      return NextResponse.json(
        { error: 'Failed to record certificate. Please try again.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      verified: true,
      hash: newCert.verification_hash,
      completed_at: newCert.completed_at
    });

  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Internal server error';
    console.error('[API/Certificate/POST] Unhandled error:', err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// GET /api/academy/certificate
// Publicly verifies a certificate's integrity via its hash
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const hash = searchParams.get('hash');

    if (!hash) {
      return NextResponse.json(
        { error: 'Query parameter "hash" is required.' },
        { status: 400 }
      );
    }

    const supabase = createRouteHandlerClient({ cookies });

    const { data: cert, error } = await supabase
      .from('academy_certificates')
      .select('user_id, path_id, completed_at')
      .eq('verification_hash', hash)
      .maybeSingle();

    if (error) {
      console.error('[API/Certificate/GET] DB select error:', error);
      return NextResponse.json(
        { error: 'Failed to verify certificate.' },
        { status: 500 }
      );
    }

    if (!cert) {
      return NextResponse.json(
        { verified: false, error: 'Certificate not found or hash is invalid.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      verified: true,
      recipient_id: cert.user_id,
      path_id: cert.path_id,
      completed_at: cert.completed_at
    });

  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Internal server error';
    console.error('[API/Certificate/GET] Unhandled error:', err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
