/**
 * Creating a sidebar enables you to:
 - create an ordered group of docs
 - render a sidebar for each doc of that group
 - provide next/previous navigation

 The sidebars can be generated from the filesystem, or explicitly defined here.

 Create as many sidebars as you want.
 */

// @ts-check

/** @type {import('@docusaurus/plugin-content-docs').SidebarsConfig} */
const sidebars = {
  // Default sidebar - reached via the Reference and Tools navbar items
  // (introduction, core-concepts, working-with-calm)
  docsSidebar: [
    {
      type: 'category',
      label: 'Introduction',
      link: {type: 'doc', id: 'introduction/introduction-index'},
      items: [
        'introduction/what-is-calm',
        'introduction/why-use-calm', 
        'introduction/key-features',
      ],
    },
    {
      type: 'category', 
      label: 'Core Concepts',
      link: {type: 'doc', id: 'core-concepts/core-concepts-index'},
      items: [
        'core-concepts/nodes',
        'core-concepts/relationships',
        'core-concepts/interfaces',
        'core-concepts/controls',
        'core-concepts/standards',
        'core-concepts/flows',
        'core-concepts/timelines',
        'core-concepts/decorators',
        'core-concepts/metadata',
        'core-concepts/patterns',
        'core-concepts/widgets',
        'core-concepts/c4'
      ],
    },
    {
      type: 'category',
      label: 'Working with CALM',
      link: {type: 'doc', id: 'working-with-calm/working-with-calm-index'},
      items: [
        'working-with-calm/how-the-tools-fit',
        'working-with-calm/calm-ai-tools',
        {
          type: 'category',
          label: 'CALM Hub',
          link: {type: 'doc', id: 'calm-hub/calm-hub-overview'},
          items: [
            'working-with-calm/calm-hub',
            'calm-hub/calm-hub-developer-guide',
            'calm-hub/calm-hub-mcp-api',
            'calm-hub/calm-hub-extension-points',
            'calm-hub/calm-hub-extension-blocks',
            'calm-hub/calm-hub-extension-navigation',
            'calm-hub/calm-hub-decorator-views',
            'calm-hub/calm-hub-extension-access',
            'calm-hub/calm-hub-github-storage',
            'working-with-calm/calm-hub-entitlements',
          ],
        },
        'working-with-calm/vscode-extension',
        {
          type: 'category',
          label: 'CALM Canvas (Preview)',
          link: {type: 'doc', id: 'calm-canvas/calm-canvas-overview'},
          items: [
            {
              type: 'category',
              label: 'Get started',
              items: ['calm-canvas/installation', 'calm-canvas/quick-start'],
            },
            {
              type: 'category',
              label: 'Model',
              items: [
                'calm-canvas/canvas-basics',
                'calm-canvas/nodes-and-containers',
                'calm-canvas/relationships',
                'calm-canvas/navigate',
                'calm-canvas/validation',
              ],
            },
            {
              type: 'category',
              label: 'Reuse and share',
              items: [
                'calm-canvas/standards-and-controls',
                'calm-canvas/patterns',
                'calm-canvas/canvas-calm-hub',
                'calm-canvas/import-export',
              ],
            },
            'calm-canvas/canvas-reference',
            'calm-canvas/move-from-calm-tools',
          ],
        },
        {
          type: 'category',
          label: 'CALM CLI',
          link: {type: 'doc', id: 'calm-cli/calm-cli-overview'},
          items: [
            'working-with-calm/cli',
            'calm-cli/generate',
            'calm-cli/validate',
            'calm-cli/docify',
            'calm-cli/template',
            'calm-cli/diff',
            'calm-cli/timeline',
            'calm-cli/hub',
            'calm-cli/workspace',
            'calm-cli/configuration',
            'calm-cli/direct-url-loading',
            'working-with-calm/directurl-auth-plugin',
          ],
        },
        'working-with-calm/validation-server',
        'working-with-calm/voice-mode',
        'working-with-calm/visualizing-architectures',
      ],
    },
  ],

  // Extensions sidebar - reached via the Extensions navbar item
  extensionsSidebar: [
    'extensions/why',
    'extensions/install',
    {
      type: 'category',
      label: 'Extensions',
      collapsed: false,
      items: ['extensions/c4', 'extensions/ea-layers'],
    },
  ],

  // Learning sidebar - tutorials
  learningSidebar: [
    'tutorials/calm-overview-presentation',
    {
      type: 'category',
      label: 'Tutorials',
      link: {type: 'doc', id: 'tutorials/tutorials'},
      collapsed: false,
      items: [
        {
          type: 'category',
          label: '🟢 Beginner',
          link: {type: 'doc', id: 'tutorials/beginner/beginner-tutorials'},
          items: [
            'tutorials/beginner/01-setup',
            'tutorials/beginner/02-first-node',
            'tutorials/beginner/03-relationships',
            'tutorials/beginner/04-vscode-extension',
            'tutorials/beginner/05-interfaces',
            'tutorials/beginner/06-metadata',
            'tutorials/beginner/07-complete-architecture',
          ],
        },
        {
          type: 'category',
          label: '🟡 Intermediate',
          link: {type: 'doc', id: 'tutorials/intermediate/intermediate-tutorials'},
          items: [
            'tutorials/intermediate/08-controls',
            'tutorials/intermediate/09-business-flows',
            'tutorials/intermediate/10-adr-linking',
            'tutorials/intermediate/11-docify',
            'tutorials/intermediate/12-calm-widgets',
            'tutorials/intermediate/13-handlebars-templates',
            'tutorials/intermediate/14-ai-advisor',
            'tutorials/intermediate/15-ops-advisor',
            'tutorials/intermediate/16-ops-docs',
            'tutorials/intermediate/17-patterns',
            'tutorials/intermediate/18-standards',
            'tutorials/intermediate/19-enforcing-standards',
            'tutorials/intermediate/20-multi-pattern-validation',
          ],
        },
        {
          type: 'category',
          label: '🔴 Advanced',
          items: [
            'tutorials/advanced/qcon-demos',
            'tutorials/advanced/hub-extension',
          ],
        },
        {
          type: 'category',
          label: '🛠️ Practitioner',
          link: {type: 'doc', id: 'tutorials/build-a-calm-architecture/build-a-calm-architecture'},
          items: [
            'tutorials/build-a-calm-architecture/tool-setup',
            'tutorials/build-a-calm-architecture/business-context',
            'tutorials/build-a-calm-architecture/define-initial-architecture',
            'tutorials/build-a-calm-architecture/refine-architecture-definition',
            'tutorials/build-a-calm-architecture/generate-documentation',
            'tutorials/build-a-calm-architecture/tutorial-key-takeaways',
            'tutorials/build-a-calm-architecture/architecture-discovery-skill-tutorial',
            'tutorials/build-a-calm-architecture/converting-controls',
           ],
        }
      ],
    },
  ],
};

export default sidebars;
