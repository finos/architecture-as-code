import type { DiagramLensContribution } from './lens.js';

export interface ExtensionContribution {
    id: string;
    title: string;
    route: string;
    /**
     * A `screen` or `chat` entry with `false` does not show in the menu or on the home card, and one with `caller` shows
     * there only when the extension's `menuRoute` lists it for the user. A link still opens it.
     */
    menu?: boolean | 'caller';
    /**
     * Only on a `chat` entry: with `caller`, the UI shows the chat anywhere, in the menu, on the home card, in the
     * inspector, in search and at `/chat`, only when the extension's `menuRoute` lists it for the user.
     */
    availability?: 'caller';
    /** Only on a `chat` entry: the first assistant message of a conversation. */
    opening?: string;
    /** Only on a `chat` entry: replies that the user can send with one click, under the opening. */
    suggestions?: string[];
    /** Only on a `chat` entry: the route streams the opening of a new conversation that shares a resource. */
    opensConversation?: boolean;
    /** Only on a `chat` entry: the route of a `designer-tab` of the same extension, which the inspector chat shows. */
    companion?: string;
    /** Only on a `chat` entry with a `companion`: `after-reply` loads the companion again after each reply that ends with `done`. */
    refreshCompanion?: 'never' | 'after-reply';
    /** Only on a `chat` entry: the files that the user can attach to a message. Hub sets `maxBytes` and `max`. */
    attachments?: ChatAttachmentRules;
}

/** The files that a chat entry takes with each message: the rules of a `file` form field, and at most `max` files. */
export interface ChatAttachmentRules {
    accept: string[];
    maxBytes?: number;
    max?: number;
}
export interface ExtensionRoute {
    id: string;
    method: string;
    path: string;
    scope: string;
    readOnly: boolean;
    /** The data that Hub reads for the user and sends as the body. Hub allows it only on a `readOnly` `POST`. */
    hubData?: string[];
}
export type ExtensionPoint = 'screen' | 'designer-tab' | 'landing-card' | 'detail-panel' | 'action' | 'search-provider' | 'chat';
/** The logo files that the manifest declares. Hub serves them at `/api/calm/extensions/<id>/logo/<light|dark>`. */
export interface ExtensionLogoFiles {
    light: string;
    dark?: string;
}
export interface ExtensionSummary {
    id: string;
    name: string;
    description?: string;
    provider?: string;
    logo?: ExtensionLogoFiles;
    hubApi: number;
    routes: ExtensionRoute[];
    /**
     * The GET `readOnly` route that lists the `caller` screens, and the chat entries with menu or availability `caller`,
     * that show for the user:
     * `{ "screens": ["<id>"], "chats": ["<id>"] }`.
     */
    menuRoute?: string;
    /** The width in CSS pixels at which the inspector opens on this extension, until the user resizes it. */
    inspectorWidth?: number;
    contributes: Partial<Record<ExtensionPoint, ExtensionContribution[]>> & {
        'diagram-lens'?: DiagramLensContribution[];
        form?: ExtensionForm[];
        wizard?: ExtensionWizard[];
    };
}
/** The `caller` screen and chat ids that an extension's menu route lists for the user. */
export interface CallerMenu {
    screens: ReadonlySet<string>;
    chats: ReadonlySet<string>;
}

export type FormFieldType = 'text' | 'multiline' | 'number' | 'choice' | 'checkbox' | 'file';

/** One labelled input of a form. Hub checked the rules at start-up, and checks each submission with the same rules. */
export interface ExtensionFormField {
    id: string;
    type: FormFieldType;
    label: string;
    help?: string;
    required?: boolean;
    default?: string | number | boolean;
    minLength?: number;
    maxLength?: number;
    minimum?: number;
    maximum?: number;
    integer?: boolean;
    options?: { value: string; label: string }[];
    /** A GET `readOnly` route that gives the options of a choice as the user types, with the text in `query`. */
    optionsFrom?: { route: string; query: string };
    /** For a file: the media types that it takes. Hub checks the type from the bytes. */
    accept?: string[];
    /** For a file: the largest file in bytes. Hub always sets it, to what the extension's request limit can carry. */
    maxBytes?: number;
    /** For a file: take up to 5 files. */
    multiple?: boolean;
}

/** A value that a form block gives a field when the form opens. A choice from a route takes its label too. */
export type FormBlockValue = string | number | boolean | { value: string; label: string };

/** The context that a form sends: none, a resource version, or a node of a resource version. */
export type FormTarget = 'none' | 'resource' | 'element';

export interface ExtensionForm {
    id: string;
    title: string;
    description?: string;
    route: string;
    target: FormTarget;
    submitLabel?: string;
    fields: ExtensionFormField[];
}
/** One step of a wizard: exactly one of `fields`, which the wizard route saves, or `forms`, ids from `contributes.form`. */
export interface ExtensionWizardStep {
    id: string;
    title: string;
    description?: string;
    fields?: ExtensionFormField[];
    forms?: string[];
}

/** A guided flow. `state` is a GET `readOnly` route that gives the progress; `route` saves a step with fields. */
export interface ExtensionWizard {
    id: string;
    title: string;
    description?: string;
    target: FormTarget;
    state: string;
    route: string;
    steps: ExtensionWizardStep[];
}

export type WizardStepStatus = 'todo' | 'done' | 'blocked';

/** The progress of a wizard, as Hub checked it. A step with no entry is `todo`. */
export interface WizardState {
    steps: Record<string, { status: WizardStepStatus; message?: string; values?: Record<string, FormBlockValue> }>;
    current?: string;
}
/** The chat entry that the operator chose (`calm.extensions.chat-provider`), by extension id and entry id. */
export interface ChatProviderRef {
    extension: string;
    contribution: string;
    /** `snapshot` when Hub applies the chat's proposals as snapshot versions, without a review (#4108). */
    applyProposals?: 'snapshot';
}
// A type, not an interface: an interface has no index signature, so it would not match ExtensionQuery.
export type ExtensionContext = {
    namespace?: string;
    /** `type/id`, for a query or a body only: a path placeholder cannot take a slash. */
    resource?: string;
    resourceType?: string;
    resourceId?: string;
    version?: string;
    selectedElement?: string;
};

export type Tone = 'positive' | 'negative' | 'warning' | 'info' | 'neutral';

/** One version of a Hub resource, and optionally the CALM `unique-id` of a node or relationship in it. */
export interface ResourceTarget {
    namespace: string;
    type: string;
    id: string;
    version: string;
    element?: string;
}

/** A Hub resource page. `extension` opens the contextual view of that extension with the resource. */
export interface HubTarget extends ResourceTarget {
    extension?: string;
}

/** A namespace without a resource, for a screen about a record of the extension, such as one review. */
export interface NamespaceTarget {
    namespace: string;
}

/**
 * A top-level extension screen. `context` is the resource or the namespace that the screen is for; the route gets it
 * as the usual context. `params` are view parameters, such as filters, sort and page: they stay in the URL and go to
 * the route.
 */
export interface ScreenTarget {
    extension: string;
    screen: string;
    context?: ResourceTarget | NamespaceTarget;
    params?: Record<string, string>;
}

/**
 * Where a link goes: exactly one of `href` (an external http or https URL), `hub` (a Hub resource page) or `screen`
 * (an extension screen). Blocks, search results and chat citations all use this shape, never an internal URL.
 */
export type Destination =
    | { href: string; hub?: never; screen?: never }
    | { hub: HubTarget; href?: never; screen?: never }
    | { screen: ScreenTarget; href?: never; hub?: never };

/** A link in a block: a destination and its label. */
export interface ScreenLinkValue {
    label: string;
    href?: string;
    hub?: HubTarget;
    screen?: ScreenTarget;
}

export interface BadgeValue {
    badge: string;
    tone?: Tone;
}

export type CellValue = string | number | BadgeValue | ScreenLinkValue;

/**
 * What a stat tile selects in the table `table` of the same reply. Without `id`, the tile shows all rows. A table with
 * inline rows keeps the rows whose cell in `column` has the text `value`; a table with a `source` sends `id` to its route.
 */
export interface StatFilter {
    table: string;
    id?: string;
    column?: string;
    value?: string;
}

export interface StatItem {
    label: string;
    value: string | number;
    filter?: StatFilter;
}

export interface TableBlockValue {
    type: 'table';
    id?: string;
    columns: string[];
    /** All rows. With a `source`, only a Hub that does not read `source` shows them. */
    rows: CellValue[][];
    search?: { label?: string; columns?: string[] };
    /** A GET `readOnly` route that returns one page of rows for the filters: `{ hubApi, rows, total }`. */
    source?: { route: string; pageSize?: number };
}

export type ScreenBlock =
    | { type: 'markdown'; text: string }
    | { type: 'keyValue'; items: { label: string; value: string | number }[] }
    | { type: 'stats'; items: StatItem[] }
    | TableBlockValue
    | { type: 'cards'; items: { title: string; subtitle?: string; link?: ScreenLinkValue }[] }
    | { type: 'alert'; tone?: Tone; text: string }
    | { type: 'links'; items: ScreenLinkValue[] }
    | { type: 'form'; form: string; values?: Record<string, FormBlockValue>; fixedTarget?: boolean }
    | { type: 'wizard'; wizard: string }
    /** A CALM document for the user to review and save (#4048). The UI checks its shape before it shows it. */
    | { type: 'proposal'; proposal: unknown }
    | SectionBlockValue;

/** Blocks under a heading that the user can open and close. Sections nest at most 2 levels. */
export interface SectionBlockValue {
    type: 'section';
    /** Unique in the reply. The open state of the section stays by id when the slot loads again. */
    id: string;
    title: string;
    /** The first state. The default is open. */
    open?: boolean;
    blocks: ScreenBlock[];
}

export interface ExtensionScreen {
    hubApi: number;
    /** On a screen, the page heading and the browser tab title in place of the contribution title. */
    heading?: string;
    title?: string;
    /** Shows a contents list of the sections above the blocks. */
    contents?: boolean;
    blocks: ScreenBlock[];
}

/** The reply of a table `source` route: one page of rows, and the number of rows that match the filters. */
export interface TableRowsReply {
    hubApi: number;
    rows: CellValue[][];
    total: number;
}

/** A resource that a user shares with the chat provider. Hub checks it and sends its document with the message. */
export interface ResourceChatContext {
    namespace: string;
    resourceType: 'architectures' | 'patterns';
    resourceId: string;
    version: string;
    selectedElement?: string;
}

/** A namespace that a user shares with the chat provider, before any architecture exists. */
export interface NamespaceChatContext {
    namespace: string;
    resourceType?: never;
    resourceId?: never;
    version?: never;
    selectedElement?: never;
}

/** What a user shares with the chat provider. Hub reads the entry's `hubData` for its namespace. */
export type ChatContext = ResourceChatContext | NamespaceChatContext;

/** A file of a user message. Only the message that the user sends now has the `content`, in base64. */
export interface ChatAttachment {
    name: string;
    type: string;
    size: number;
    content?: string;
}

export interface ChatMessage {
    role: 'user' | 'assistant';
    content: string;
    attachments?: ChatAttachment[];
}

/** The body of `POST /api/calm/extensions/<id>/chat/<entry>`. */
export interface ChatRequest {
    conversationId: string;
    messageId: string;
    messages: ChatMessage[];
    context?: ChatContext;
}
