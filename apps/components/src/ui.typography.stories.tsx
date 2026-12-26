import type { Story } from '@ladle/react';
import { colors, ElectoralBar, Select, Slider, typography, useParam } from '@models/ui';
import type { CSSProperties } from 'react';

export default { title: 'UI' };

const names = ['Figtree', 'Lato', 'Rubik', 'Manrope', 'Crimson Text', 'IBM Plex Mono', 'System mono'];
const families = [
  'var(--models-font-figtree)', 'var(--models-font-lato)', 'var(--models-font-rubik)',
  'var(--models-font-manrope)', 'var(--models-font-crimson)',
  'var(--models-font-plex)', 'ui-monospace, monospace',
];
const stack: CSSProperties = { display: 'grid', gap: 20, alignContent: 'start', minWidth: 0 };

export const Typography: Story = () => {
  const sans = useParam('sans', 'Figtree', { label: 'Interface', options: names.slice(0, 4) });
  const body = useParam('body', 'Lato', { label: 'Body', options: names.slice(0, 5) });
  const display = useParam('display', 'Rubik', { label: 'Headline', options: names.slice(0, 5) });
  const mono = useParam('mono', 'IBM Plex Mono', { label: 'Code', options: names.slice(5) });
  const votes = useParam('votes', 268, { label: 'Democratic votes', min: 200, max: 338 });
  const family = (name: string) => families[names.indexOf(name)];
  const theme = {
    '--models-font-sans': family(sans.value),
    '--models-font-body': family(body.value),
    '--models-font-display': family(display.value),
    '--models-font-mono': family(mono.value),
  } as CSSProperties;

  return (
    <div style={{ ...stack, gap: 32, padding: 'clamp(16px, 4vw, 48px)', background: '#fafaf8', color: colors.ink }}>
      <header>
        <div style={{ ...typography.label, color: colors.accent }}>Models / Design system</div>
        <h1 style={{ ...typography.heading, margin: '6px 0 0', fontSize: '2rem' }}>Typography</h1>
      </header>
      <div style={{ display: 'grid', gap: 32, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))' }}>
        <div style={stack}>
          {[display, body, sans, mono].map(param => <Select key={param.schema.name} param={param} />)}
        </div>
        <article style={{ ...theme, ...stack, background: 'white', border: '1px solid ' + colors.line, borderRadius: 12, padding: 24 }}>
          <span style={{ ...typography.label, color: colors.accent }}>Fictional scenario</span>
          <h2 style={{ ...typography.display, fontSize: 'clamp(2rem, 3.5vw, 2.625rem)', margin: 0 }}>Road to 270</h2>
          <p style={{ ...typography.body, margin: 0 }}>How close is the race? Shift electoral votes between the two parties to see who wins a majority.</p>
          <ElectoralBar dem={votes.value} rep={538 - votes.value} />
          <Slider param={votes} />
          <code style={{ ...typography.code, overflowWrap: 'anywhere' }}>votes = [{votes.value}, {538 - votes.value}]</code>
        </article>
      </div>
      <section style={theme}>
        {Object.entries({
          display: 'Election night', heading: 'State by state', body: 'Vote share across all 50 states and D.C.',
          control: 'Show county borders', label: 'Projected margin', caption: 'Last updated on November 3',
          value: '+2.5 pp   51.2%   0123456789', code: 'const margin = votes[0] - votes[1];',
        } satisfies Record<keyof typeof typography, string>).map(([role, text]) => (
          <div key={role} style={{ display: 'grid', gridTemplateColumns: '25% 1fr', alignItems: 'center',
            paddingBlock: 18, borderTop: '1px solid ' + colors.line, overflowWrap: 'anywhere' }}>
            <span style={{ ...typography.caption, color: colors.muted }}>{role}</span>
            <span style={typography[role as keyof typeof typography]}>{text}</span>
          </div>
        ))}
      </section>
    </div>
  );
};
