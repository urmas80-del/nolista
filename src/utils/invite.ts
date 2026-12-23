import { supabase } from '../../lib/supabase';
import { friendlyError } from './errors';
import { parseInviteTarget } from './invite-target';

export type InviteResult = { ok: true; label: string } | { ok: false; message: string };

/**
 * Invite someone to a board by email or invite code.
 * Codes are resolved in the database to the person's sign-in email, so the
 * invite always reaches the right account.
 */
export async function sendInvite(sheetId: string, input: string): Promise<InviteResult> {
  const target = parseInviteTarget(input);
  if (target.kind === 'invalid') return { ok: false, message: target.message };

  const { data: userData } = await supabase.auth.getUser();
  const me = userData.user;
  if (!me) return { ok: false, message: 'Please sign in again.' };

  if (target.kind === 'code') {
    const { data, error } = await supabase.rpc('invite_by_handle', {
      p_sheet_id: sheetId,
      p_handle: target.code,
    });
    if (error) return { ok: false, message: friendlyError(error, 'invite') };
    return { ok: true, label: (data as string | null) ?? target.code };
  }

  if (target.email === me.email?.toLowerCase()) {
    return { ok: false, message: "That's your own email." };
  }
  const { error } = await supabase.from('board_invites').insert({
    sheet_id: sheetId,
    invited_email: target.email,
    invited_by: me.id,
  });
  if (error) return { ok: false, message: friendlyError(error, 'invite') };
  return { ok: true, label: target.email };
}
