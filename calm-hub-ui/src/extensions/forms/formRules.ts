import { Destination, ExtensionContext, ExtensionForm, ExtensionFormField, FormBlockValue } from '../../model/extensions.js';
import { isDestination } from '../../navigation/destinations.js';

/** A file as the form sends it: Hub checks the content, in base64, against the size and the type. */
export interface FormFile {
    name: string;
    type: string;
    size: number;
    content: string;
}

/**
 * What a field holds while the user edits it: a number stays text until the form is sent. A file field holds what it
 * sends: one file, a list when it takes several, or `''` for none.
 */
/** The rules that a file must meet: those of a `file` form field, or of the attachments of a chat entry. */
export type FileRules = Pick<ExtensionFormField, 'accept' | 'maxBytes'>;

export type FieldValue = string | boolean | FormFile | FormFile[];
export type FormInput = Record<string, string | number | boolean | FormFile | FormFile[]>;

// The same caps and messages as ExtensionForms in calm-hub, so the UI shows the error that Hub would return.
const TEXT_MAX_LENGTH = 1000;
const MULTILINE_MAX_LENGTH = 10000;
// eslint-disable-next-line no-control-regex
const TEXT_FORBIDDEN = /[\u0000-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const MULTILINE_FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
// A whole number as digits, so a fraction or a large exponent cannot round to a whole number without a message.
const WHOLE = /^[+-]?\d+$/;
const SAFE_INTEGER_MESSAGE = `Enter a whole number from ${Number.MIN_SAFE_INTEGER} to ${Number.MAX_SAFE_INTEGER}.`;

/**
 * The value under a field id, but only an own property. A field id such as `constructor` or `toString` is valid, and
 * a plain object inherits a function under that name.
 */
export const own = <T>(record: Record<string, T> | undefined, id: string): T | undefined =>
    record && Object.hasOwn(record, id) ? record[id] : undefined;

export const maxLength = (field: ExtensionFormField) => {
    const cap = field.type === 'multiline' ? MULTILINE_MAX_LENGTH : TEXT_MAX_LENGTH;
    return field.maxLength === undefined ? cap : Math.min(field.maxLength, cap);
};

/** The value that a field shows from a block value or its default. A checkbox shows only `true` as ticked. */
function shown(field: ExtensionFormField, value: FormBlockValue | undefined): FieldValue {
    // A block value cannot give a file: the user always picks it.
    if (field.type === 'file') return '';
    if (value === undefined) return field.type === 'checkbox' ? false : '';
    // A saved checkbox value that is not a boolean stays as text, so the form shows its error and never sends it unseen.
    if (field.type === 'checkbox' && typeof value === 'boolean') return value;
    return typeof value === 'object' ? value.value : String(value);
}

/**
 * The values that the fields show when the form opens: the block `values`, the saved data, in place of the field
 * defaults. A value of another type than its field shows as text, so the user sees its error and Hub never sends it
 * unseen.
 */
export function initialValues(form: ExtensionForm, values?: Record<string, FormBlockValue>): Record<string, FieldValue> {
    return Object.fromEntries(
        form.fields.map((field) => {
            const given = own(values, field.id);
            return [field.id, shown(field, given === undefined ? field.default : given)];
        })
    );
}

/** The labels of the block values of choices from a route, so a field shows a label before it calls the route. */
export function initialLabels(values?: Record<string, FormBlockValue>): Record<string, string> {
    return Object.fromEntries(
        Object.entries(values ?? {}).flatMap(([id, value]) => (typeof value === 'object' && value !== null ? [[id, value.label]] : []))
    );
}

function requiredMessage(field: ExtensionFormField) {
    if (field.type === 'file') return FILE_REQUIRED;
    return field.type === 'choice' ? 'Choose an option.' : field.type === 'checkbox' ? 'Tick this box to continue.' : 'Enter a value.';
}

// The same types, limits and messages as ExtensionFormFiles in calm-hub.
const FILE_TYPES: Record<string, string> = {
    'application/pdf': 'PDF',
    'image/png': 'PNG',
    'image/jpeg': 'JPEG',
    'image/gif': 'GIF',
    'image/webp': 'WebP',
    'text/plain': 'plain text',
    'text/csv': 'CSV',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PowerPoint',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel',
};
export const MAX_FILES = 5;
const MAX_NAME_LENGTH = 255;
const FILE_REQUIRED = 'Choose a file.';
const UNREADABLE = 'The file cannot be read. Choose it again.';
const NAME_MESSAGE = `Rename the file to one line of at most ${MAX_NAME_LENGTH} characters, with no folder.`;
const FILE_KEYS = ['name', 'type', 'size', 'content'];
// eslint-disable-next-line no-control-regex
const NAME_FORBIDDEN = /[\u0000-\u001f\u007f/\\:\u0085\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0));
// The extension that the name of each Office type must end in, so that a backend that keeps the name gets no .xlsm.
const OFFICE_EXTENSIONS: Record<string, string> = {
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
};
// Only ASCII letters, as Hub does: Unicode case folding maps ſ to s.
const asciiLower = (text: string) => text.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
const SIGNATURES: Record<string, (bytes: Uint8Array) => boolean> = {
    'application/pdf': (b) => startsWith(b, 0, ascii('%PDF-')),
    'image/png': (b) => startsWith(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    'image/jpeg': (b) => startsWith(b, 0, [0xff, 0xd8, 0xff]),
    'image/gif': (b) => startsWith(b, 0, ascii('GIF87a')) || startsWith(b, 0, ascii('GIF89a')),
    'image/webp': (b) => startsWith(b, 0, ascii('RIFF')) && startsWith(b, 8, ascii('WEBP')),
    'text/plain': isText,
    'text/csv': isText,
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': (b) => isOffice(b, 'ppt/presentation.xml'),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': (b) => isOffice(b, 'word/document.xml'),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': (b) => isOffice(b, 'xl/workbook.xml'),
};

function startsWith(bytes: Uint8Array, offset: number, prefix: number[]) {
    return bytes.length >= offset + prefix.length && prefix.every((byte, i) => bytes[offset + i] === byte);
}

/** A ZIP archive whose directory names [Content_Types].xml and the main part, and no macros. Only the names are read. */
function isOffice(bytes: Uint8Array, part: string) {
    const names = zipNames(bytes);
    return (
        names !== null &&
        names.has('[content_types].xml') &&
        names.has(part) &&
        ![...names].some((name) => name.endsWith('vbaproject.bin') || name.startsWith('xl/macrosheets/'))
    );
}

const ZIP_END_LENGTH = 22;
const ZIP64 = 0xffffffff;
const u16 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const u32 = (b: Uint8Array, at: number) => u16(b, at) + u16(b, at + 2) * 0x10000;

/**
 * The names in the central directory in lower case, or null unless the bytes are one plain ZIP archive, as Hub reads it:
 * each name once, no comment, and the local entries one after the other from the first byte to the directory.
 */
function zipNames(b: Uint8Array): Set<string> | null {
    const end = b.length - ZIP_END_LENGTH;
    if (end < 0 || !startsWith(b, end, [0x50, 0x4b, 5, 6]) || u16(b, end + 20) !== 0) return null;
    const count = u16(b, end + 10);
    const start = u32(b, end + 16);
    if (u16(b, end + 4) !== 0 || u16(b, end + 6) !== 0 || u16(b, end + 8) !== count || start + u32(b, end + 12) !== end) return null;
    const names = new Set<string>();
    const entries: number[] = [];
    let at = start;
    for (let i = 0; i < count; i++) {
        if (at + 46 > end || !startsWith(b, at, [0x50, 0x4b, 1, 2])) return null;
        const nameLength = u16(b, at + 28);
        const next = at + 46 + nameLength + u16(b, at + 30) + u16(b, at + 32);
        if (next > end || u16(b, at + 32) !== 0 || u16(b, at + 34) !== 0) return null;
        // One character for each byte, as Hub reads ISO-8859-1. A loop, not a spread: a name can have 65535 bytes.
        let name = '';
        for (let i = at + 46; i < at + 46 + nameLength; i++) name += String.fromCharCode(b[i]);
        name = name.toLowerCase();
        if (names.has(name)) return null;
        names.add(name);
        entries.push(at);
        at = next;
    }
    if (at !== end) return null;
    entries.sort((x, y) => u32(b, x + 42) - u32(b, y + 42));
    let expected = 0;
    for (const entry of entries) {
        expected = entryEnd(b, entry, expected, start);
        if (expected < 0) return null;
    }
    return expected === start ? names : null;
}

/** Where the local entry ends, with its data descriptor, or -1 unless it starts at expected and matches the directory entry. */
function entryEnd(b: Uint8Array, entry: number, expected: number, directory: number) {
    const size = u32(b, entry + 20);
    const nameLength = u16(b, entry + 28);
    if (u32(b, entry + 42) !== expected || size === ZIP64 || u32(b, entry + 24) === ZIP64 || expected + 30 > directory) return -1;
    if (!startsWith(b, expected, [0x50, 0x4b, 3, 4])) return -1;
    let dataEnd = expected + 30 + nameLength + u16(b, expected + 28) + size;
    if (u32(b, expected + 18) === ZIP64 || u32(b, expected + 22) === ZIP64 || u16(b, expected + 26) !== nameLength || dataEnd > directory) return -1;
    if (!b.subarray(expected + 30, expected + 30 + nameLength).every((byte, i) => byte === b[entry + 46 + i])) return -1;
    // Flag bit 3: a data descriptor with the sizes of the directory follows the data, with or without its signature.
    if ((u16(b, expected + 6) ^ u16(b, entry + 8)) & 8) return -1;
    if (u16(b, entry + 8) & 8) {
        const full = u32(b, entry + 24);
        if (startsWith(b, dataEnd, [0x50, 0x4b, 7, 8]) && hasSizes(b, dataEnd + 8, directory, size, full)) dataEnd += 16;
        else if (hasSizes(b, dataEnd + 4, directory, size, full)) dataEnd += 12;
        else return -1;
    }
    return dataEnd;
}

function hasSizes(b: Uint8Array, at: number, directory: number, compressed: number, full: number) {
    return at + 8 <= directory && u32(b, at) === compressed && u32(b, at + 4) === full;
}

/** UTF-8 with no control character but a tab and line breaks. */
function isText(bytes: Uint8Array) {
    if (bytes.length === 0) return false;
    try {
        return !MULTILINE_FORBIDDEN.test(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
        return false;
    }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

// A form checks its values on each render, so each file is decoded once.
const decoded = new WeakMap<object, Uint8Array | null>();

/** Only canonical base64 with padding, as Hub reads it. */
function decode(file: Record<string, unknown>, content: string): Uint8Array | null {
    if (decoded.has(file)) return decoded.get(file)!;
    let bytes: Uint8Array | null = null;
    if (content.length % 4 === 0) {
        try {
            const binary = atob(content);
            if (btoa(binary) === content) bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        } catch {
            bytes = null;
        }
    }
    decoded.set(file, bytes);
    return bytes;
}

/** The type that the bytes hold, from the types that the field accepts. The browser's type wins a tie, such as text. */
export function detectType(field: FileRules, browserType: string, bytes: Uint8Array): string {
    const accept = field.accept ?? [];
    const match = [browserType, ...accept].find((type) => accept.includes(type) && SIGNATURES[type]?.(bytes));
    return match ?? browserType;
}

function base64(bytes: Uint8Array): string {
    let binary = '';
    // In chunks: one call with every byte as an argument overflows the stack for a large file.
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
}

/**
 * Reads a file into the value that the form sends. A file over `maxBytes` is not read: it keeps its size, so the form
 * shows the size message, and no content. The type comes from the bytes, as Hub reads it.
 */
export async function readFile(field: FileRules, file: File): Promise<FormFile> {
    if (field.maxBytes !== undefined && file.size > field.maxBytes) {
        return { name: file.name, type: file.type, size: file.size, content: '' };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { name: file.name, type: detectType(field, file.type, bytes), size: bytes.length, content: base64(bytes) };
}

/** A size as people read it, never more than the number of bytes: 900 bytes, 1.5 KB, 5 MB. */
export function sizeText(bytes: number): string {
    if (bytes < 1024) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
    const unit = bytes < 1024 * 1024 ? 1024 : 1024 * 1024;
    const tenths = Math.floor((bytes * 10) / unit);
    return `${Math.floor(tenths / 10)}${tenths % 10 === 0 ? '' : `.${tenths % 10}`} ${unit === 1024 ? 'KB' : 'MB'}`;
}

/** "a PDF", "a PDF or PNG", "an Excel or CSV". */
function typeList(accept: string[]) {
    const names = accept.map((type) => FILE_TYPES[type] ?? type);
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
    return `${/^[AEIOU]/.test(list) ? 'an' : 'a'} ${list}`;
}

/** The message for a file name that Hub refuses, or undefined. */
export function fileNameError(name: string): string | undefined {
    const ok =
        name !== '' && name.length <= MAX_NAME_LENGTH && name !== '.' && name !== '..' && !NAME_FORBIDDEN.test(name) && !LONE_SURROGATE.test(name);
    return ok ? undefined : NAME_MESSAGE;
}

/** The message for one file that Hub refuses, or undefined. */
export function checkFile(field: FileRules, file: unknown): string | undefined {
    if (!isRecord(file) || Object.keys(file).length !== FILE_KEYS.length || Object.keys(file).some((key) => !FILE_KEYS.includes(key))) {
        return UNREADABLE;
    }
    const { name, type, size, content } = file;
    if (typeof name !== 'string' || typeof type !== 'string' || !Number.isSafeInteger(size) || (size as number) < 0 || typeof content !== 'string') {
        return UNREADABLE;
    }
    const nameError = fileNameError(name);
    if (nameError) return nameError;
    if (field.maxBytes !== undefined && (size as number) > field.maxBytes) return `Choose a file of at most ${sizeText(field.maxBytes)}.`;
    const bytes = decode(file, content);
    if (!bytes || bytes.length !== size) return UNREADABLE;
    const accept = field.accept ?? [];
    if (!accept.includes(type) || !SIGNATURES[type]?.(bytes)) return `Choose ${typeList(accept)} file.`;
    const extension = OFFICE_EXTENSIONS[type];
    if (extension && !asciiLower(name.slice(-extension.length)).endsWith(extension)) return `Rename the file to end in ${extension}.`;
    return undefined;
}

function fileError(field: ExtensionFormField, value: unknown): string | undefined {
    const multiple = field.multiple === true;
    if (multiple ? !Array.isArray(value) : !isRecord(value)) return UNREADABLE;
    const files = multiple ? (value as unknown[]) : [value];
    if (files.length > MAX_FILES) return `Choose at most ${MAX_FILES} files.`;
    for (const file of files) {
        const error = checkFile(field, file);
        if (error) return error;
    }
    return undefined;
}

function textError(field: ExtensionFormField, text: string): string | undefined {
    const multiline = field.type === 'multiline';
    if ((multiline ? MULTILINE_FORBIDDEN : TEXT_FORBIDDEN).test(text) || LONE_SURROGATE.test(text)) {
        return multiline ? 'Remove the control characters.' : 'Enter one line of text.';
    }
    if (text.length > maxLength(field)) return `Enter at most ${maxLength(field)} characters.`;
    if (field.minLength !== undefined && text.length < field.minLength) return `Enter at least ${field.minLength} characters.`;
    return undefined;
}

function numberError(field: ExtensionFormField, text: string, value: number): string | undefined {
    if (field.integer && !WHOLE.test(text)) return 'Enter a whole number.';
    const { minimum: min, maximum: max } = field;
    if ((min !== undefined && value < min) || (max !== undefined && value > max)) {
        return min !== undefined && max !== undefined
            ? `Enter a number from ${min} to ${max}.`
            : min !== undefined
              ? `Enter ${min} or more.`
              : `Enter ${max} or less.`;
    }
    // JavaScript and many JSON parsers cannot hold a larger whole number exactly.
    if (field.integer && !Number.isSafeInteger(value)) return SAFE_INTEGER_MESSAGE;
    return undefined;
}

/** The input to send, with only the fields that have a value, and a message for each field that fails. */
export function checkValues(form: ExtensionForm, values: Record<string, FieldValue>): { input: FormInput; errors: Record<string, string> } {
    const input: FormInput = {};
    const errors: Record<string, string> = {};
    for (const field of form.fields) {
        const value = own(values, field.id);
        if (field.type === 'checkbox') {
            if (typeof value === 'string') errors[field.id] = 'Tick the box or leave it clear.';
            else if (field.required && value !== true) errors[field.id] = requiredMessage(field);
            else input[field.id] = value === true;
            continue;
        }
        if (field.type === 'file') {
            if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
                if (field.required) errors[field.id] = requiredMessage(field);
                continue;
            }
            const error = fileError(field, value);
            if (error) errors[field.id] = error;
            else input[field.id] = value as FormFile | FormFile[];
            continue;
        }
        const text = typeof value === 'string' ? value : '';
        if (text === '' || (field.required && text.trim() === '')) {
            if (field.required) errors[field.id] = requiredMessage(field);
            continue;
        }
        if (field.type === 'number') {
            const number = DECIMAL.test(text.trim()) ? Number(text.trim()) : NaN;
            const error = Number.isFinite(number) ? numberError(field, text.trim(), number) : 'Enter a number.';
            if (error) errors[field.id] = error;
            else input[field.id] = number;
        } else if (field.type === 'choice' && field.optionsFrom) {
            // The UI does not hold the whole list either, so it checks what Hub checks: one line of text.
            const error = textError(field, text);
            if (error) errors[field.id] = error;
            else input[field.id] = text;
        } else if (field.type === 'choice') {
            if (field.options?.some((option) => option.value === text)) input[field.id] = text;
            else errors[field.id] = 'Choose one of the options.';
        } else {
            const error = textError(field, text);
            if (error) errors[field.id] = error;
            else input[field.id] = text;
        }
    }
    return { input, errors };
}

const RESOURCE_KEYS = ['namespace', 'resourceType', 'resourceId', 'version'] as const;

/**
 * The target that a form sends from a context, or undefined while the context lacks a value the form needs. A
 * resource target also keeps the selected node, when there is one.
 */
export function formTarget(form: ExtensionForm, context: ExtensionContext | undefined): ExtensionContext | undefined {
    if (form.target === 'none') return {};
    if (!context || RESOURCE_KEYS.some((key) => !context[key])) return undefined;
    if (form.target === 'element' && !context.selectedElement) return undefined;
    const { namespace, resourceType, resourceId, version, selectedElement } = context;
    return {
        namespace,
        resource: `${resourceType}/${resourceId}`,
        resourceType,
        resourceId,
        version,
        ...(selectedElement ? { selectedElement } : {}),
    };
}

export const sameTarget = (a: ExtensionContext | undefined, b: ExtensionContext | undefined) =>
    JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A short name of a target for notices: "demo architectures/1 1.0.0, node api-gateway". */
export function targetName(target: ExtensionContext): string {
    const resource = [target.namespace, target.resource, target.version].filter(Boolean).join(' ');
    return target.selectedElement ? `${resource}, node ${target.selectedElement}` : resource;
}

/** A lower-case version 4 UUID. crypto.randomUUID needs a secure context, and Hub can be served over plain http. */
export function newSubmissionId(random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string {
    const bytes = random(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A `next` link of a success reply, if it is a label and a valid destination. Hub checked its namespaces. */
export function nextLink(value: unknown) {
    if (typeof value !== 'object' || value === null) return undefined;
    const { label, ...destination } = value as Record<string, unknown>;
    if (typeof label !== 'string' || !label.trim() || label.length > 200 || !isDestination(destination)) return undefined;
    return { label, ...(destination as Destination) };
}
