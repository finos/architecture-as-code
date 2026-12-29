import React from 'react';
import Content from '@theme-original/DocItem/Content';
import Admonition from '@theme/Admonition';
import Link from '@docusaurus/Link';
import {useDoc} from '@docusaurus/plugin-content-docs/client';

// Delete this file when CALM Canvas 1.0 is released.
export default function ContentWrapper(props) {
    const {metadata} = useDoc();
    return (
        <>
            {metadata.id.startsWith('calm-canvas/') && (
                <Admonition type="caution" title="Preview">
                    These pages describe CALM Canvas 1.0, currently available as a 0.9 pre-release version. It is a
                    significant improvement over the 0.6 VS Code extension, though some 0.6 features are not in Canvas
                    yet. See <Link to="/calm-canvas/move-from-calm-tools">Move from CALM Tools</Link>.
                </Admonition>
            )}
            <Content {...props} />
        </>
    );
}
