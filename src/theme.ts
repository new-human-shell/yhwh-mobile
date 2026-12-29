export const colors = {
  background: '#1b1b20',
  rail: '#17171c',
  panel: '#24232a',
  raised: '#2b2932',
  line: '#37343e',
  text: '#eae7ef',
  muted: '#aaa6b5',
  lavender: '#c5b3f3',
  selected: '#3b304f',
  gold: '#d8bc86',
  danger: '#f0a7a7',
};

// The workshop is another surface of this app, not an independently themed app.
export function agentTheme(options: {panel?: string; accent?: string} = {}) {
  return {
    mode: 'dark' as const,
    background: options.panel ?? colors.background,
    panel: colors.panel,
    raised: colors.raised,
    line: colors.line,
    text: colors.text,
    muted: colors.muted,
    accent: options.accent ?? colors.lavender,
    onAccent: colors.background,
  };
}
