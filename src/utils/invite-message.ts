/** The text sent from the Home "better together" card. */
export function inviteMessage(code: string, links: { web: string; android?: string | null }): string {
  return [
    'Join me on Nolista: family lists we share live.',
    `Web: ${links.web}`,
    ...(links.android ? [`Android app: ${links.android}`] : []),
    `My invite code: ${code}. Send me yours (Nolista → Settings) and I'll share my lists with you.`,
  ].join('\n');
}
