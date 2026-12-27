/* eslint-disable no-undef */

// Docusaurus copies the file that a local link or image names into the site, and webpack can read another file from its
// query or after a `!`. So these, `..` or `@site` in CALM text could publish a file from the build machine.
const leavesSite = (url) => {
    try {
        // It does not copy a target that has a protocol or a host.
        const { protocol, host } = new URL(url, 'unspecified://');
        if (protocol !== 'unspecified:' || host) return false;
        // It can decode a page link two times, so `%` must not remain.
        return /\.\.|[?!%]|^@site/.test(decodeURIComponent(url.split('#')[0]).replace(/\s/g, ''));
    } catch {
        return true;
    }
};

function removeParentLinks() {
    const visit = (node) => {
        if (['link', 'definition'].includes(node.type) && leavesSite(node.url)) {
            node.url = '#';
        } else if (node.type === 'image' && leavesSite(node.url)) {
            // An image with a '#' or empty target fails the build.
            Object.assign(node, { type: 'text', value: node.alt || '' });
        }
        (node.children || []).forEach(visit);
    };
    return visit;
}

module.exports = {
    title: 'My Docusaurus Docs',
    tagline: 'Generated documentation from CALM',
    url: 'http://localhost',
    baseUrl: '/',
    onBrokenLinks: 'throw',
    favicon: 'img/favicon.ico',
    organizationName: 'my-org',
    projectName: 'calm-docs',

    themeConfig: {
        navbar: {
            title: 'CALM Documentation',
            logo: {
                alt: 'Calm Logo',
                src: 'img/2025_CALM_Icon.svg',
            },
        },
    },

    themes: [
        '@docusaurus/theme-mermaid',
    ],
    markdown: {
        // Plain Markdown for .md pages: as MDX, a {...} in CALM text would run as JavaScript.
        format: 'detect',
        mermaid: true,
        hooks: {
            onBrokenMarkdownLinks: 'warn'
        }
    },
    stylesheets: [
        '/css/custom.css'
    ],
    presets: [
        [
            'classic',
            {
                docs: {
                    sidebarPath: require.resolve('./sidebars.js'),
                    routeBasePath: '/',
                    beforeDefaultRemarkPlugins: [removeParentLinks]
                },
            },
        ],
    ],
    plugins: [
        [
            require.resolve('docusaurus-plugin-search-local'),
            {
                indexDocs: true,
                indexPages: true,
                highlightSearchTermsOnTargetPage: true,
                removeDefaultStopWordFilter: true
            },
        ],
    ],
};
