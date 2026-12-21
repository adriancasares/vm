import type { Story } from '@ladle/react';
import { Select, Toggle, typography, useParam } from '@models/ui';

export default { title: 'UI' };

const palettes: Record<string, string[]> = {
  'Blue and red': ['#234977', '#5388bd', '#adcde7', '#f1efeb', '#edb1a3', '#d66151', '#933031'],
  'Teal and gold': ['#135751', '#2b897b', '#90c9b8', '#f1efeb', '#f8d28d', '#d69139', '#90531d'],
  'Purple and green': ['#52336e', '#8856a7', '#c1a4d2', '#f1efeb', '#a3cda6', '#56935d', '#27573d'],
};

export const LayerControls: Story = () => {
  const palette = useParam('palette', 'Teal and gold', { label: 'Color scale', options: Object.keys(palettes) });
  const reverse = useParam('reverse', false, { label: 'Reverse colors' });
  const borders = useParam('borders', true, { label: 'Show borders' });
  const labels = useParam('labels', true, { label: 'Show values' });
  return (
    <div style={{ display: 'grid', gap: 18, maxWidth: 360, margin: '32px auto', padding: 16 }}>
      <h2 style={{ ...typography.heading, margin: 0 }}>Margin legend</h2>
      <div style={{ display: 'flex', gap: borders.value ? 2 : 0 }}>
        {palettes[palette.value].map((_, i, colors) => (
          <span key={i} style={{ ...typography.caption, flex: 1, textAlign: 'center' }}>
            <span style={{ display: 'block', height: 32, background: colors[reverse.value ? 6 - i : i] }} />
            {labels.value && (i - 3) * 5}
          </span>
        ))}
      </div>
      <Select param={palette} renderOption={option => <>
        <span aria-hidden="true" style={{ display: 'flex', borderRadius: 4, overflow: 'hidden' }}>
          {palettes[option].map(color => <span key={color} style={{ background: color, width: 10, height: 20 }} />)}
        </span>
        {option}
      </>} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        <Toggle param={reverse} />
        <Toggle param={borders} variant="checkbox" />
        <Toggle param={labels} variant="button" />
      </div>
    </div>
  );
};
