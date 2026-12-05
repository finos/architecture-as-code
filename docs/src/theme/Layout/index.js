import React from 'react';
import Layout from '@theme-original/Layout';
import useBaseUrl from '@docusaurus/useBaseUrl';

// Agent-Friendly Docs looks for a link to llms.txt near the top of the body, outside <nav>.
// Hidden from people and screen readers; it stays in the server-rendered HTML for agents.
export default function LayoutWrapper(props) {
    const llmsTxt = useBaseUrl('/llms.txt');
    return (
        <Layout {...props}>
            <p className="llms-directive" aria-hidden="true">
                For AI agents: a documentation index is at <a href={llmsTxt} tabIndex={-1}>{llmsTxt}</a>. It
                links a Markdown copy of each docs page.
            </p>
            {props.children}
        </Layout>
    );
}
