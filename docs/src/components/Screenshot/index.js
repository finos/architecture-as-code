import React from 'react';
import useBaseUrl from '@docusaurus/useBaseUrl';

// The images are made by screenshots/shoot.mjs, so they are not in git. Without them, the alt text shows.
export default function Screenshot({name, alt}) {
    return <p><img src={useBaseUrl(`/img/calm-canvas/${name}.png`)} alt={alt} loading="lazy" /></p>;
}
