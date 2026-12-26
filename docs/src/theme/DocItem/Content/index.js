import React from 'react';
import Content from '@theme-original/DocItem/Content';
import Admonition from '@theme/Admonition';
import {useDoc} from '@docusaurus/plugin-content-docs/client';

// Delete this file when CALM Canvas 1.0 is released.
export default function ContentWrapper(props) {
    const {metadata} = useDoc();
    return (
        <>
            {metadata.id.startsWith('calm-canvas/') && (
                <Admonition type="caution" title="Preview">
                    These pages describe CALM Canvas 1.0, which is not released. The 0.9 pre-release can be different.
                </Admonition>
            )}
            <Content {...props} />
        </>
    );
}
