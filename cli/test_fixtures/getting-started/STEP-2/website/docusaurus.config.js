/* eslint-disable no-undef */

// Docusaurus copies the file that a relative link or image names into the site, so a `..` in CALM text
// could publish a file from the build machine. It does not copy http or https URLs.
const leavesSite = (url) => !/^https?:/i.test(url) && url.replace(/%2e|[\t\r\n]/gi, (c) => (c.length > 1 ? '.' : '')).includes('..');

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
