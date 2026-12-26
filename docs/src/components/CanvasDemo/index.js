import React from 'react';
import useBaseUrl from '@docusaurus/useBaseUrl';

export default function CanvasDemo({name, title}) {
    const src = useBaseUrl(`/canvas-demo/player.html#${name}`);
    return <iframe src={src} title={title} loading="lazy" style={{width: '100%', aspectRatio: '1200 / 660', border: 0}} />;
}
