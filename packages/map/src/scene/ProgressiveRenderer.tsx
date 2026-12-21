import { useEffect, useState } from 'react';
import { canDraw, Guard } from '../progressive/webgl.tsx';
import { SvgRenderer } from './SvgRenderer.tsx';
import type { RendererProps } from './renderer.ts';

type DeckComponent = typeof import('./DeckRenderer.tsx').DeckRenderer;

/** Both surfaces share the same camera, compiled layers and event handlers. */
export function ProgressiveRenderer({ enhance, ...props }: RendererProps & { enhance: boolean }) {
  const [Deck, setDeck] = useState<DeckComponent>();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enhance || failed || Deck || !canDraw()) return;
    let active = true;
    import('./DeckRenderer.tsx').then(
      module => { if (active) setDeck(() => module.DeckRenderer); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [enhance, failed, Deck]);

  const live = enhance && Deck && ready && !failed;
  const fallback = () => setFailed(true);
  return <>
    {!live && <SvgRenderer {...props} />}
    {enhance && Deck && !failed && (
      <div aria-hidden={!live} style={{ position: 'absolute', inset: 0, visibility: live ? 'visible' : 'hidden' }}>
        <Guard onFailure={fallback}>
          <Deck {...props} onFirstDraw={() => setReady(true)} onError={fallback} />
        </Guard>
      </div>
    )}
  </>;
}
