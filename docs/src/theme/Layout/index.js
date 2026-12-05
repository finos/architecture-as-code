import React from 'react';
import Layout from '@theme-original/Layout';

// Agent-Friendly Docs looks for a link to llms.txt near the top of the body, outside <nav>.
// Hidden from people and screen readers; it stays in the server-rendered HTML for agents.
export default function LayoutWrapper(props) {
    return (
        <Layout {...props}>
            <p className="llms-directive" aria-hidden="true">
                For AI agents: a documentation index is at <a href="/llms.txt" tabIndex={-1}>/llms.txt</a>. A
                Markdown copy of each docs page is at the page URL with .md added.
            </p>
            {props.children}
        </Layout>
    );
}
