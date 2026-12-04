import { DragEvent, useRef, useState } from 'react';
import { ExtensionFormField } from '../../model/extensions.js';
import { detectType, FieldValue, FormFile, MAX_FILES, sizeText } from './formRules.js';

interface FileFieldInputProps {
    field: ExtensionFormField;
    value: FieldValue;
    aria: Record<string, unknown>;
    invalid: boolean;
    onChange: (value: FieldValue) => void;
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
async function readFile(field: ExtensionFormField, file: File): Promise<FormFile> {
    if (field.maxBytes !== undefined && file.size > field.maxBytes) {
        return { name: file.name, type: file.type, size: file.size, content: '' };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { name: file.name, type: detectType(field, file.type, bytes), size: bytes.length, content: base64(bytes) };
}

const filesOf = (value: FieldValue): FormFile[] =>
    Array.isArray(value) ? value : typeof value === 'object' && value !== null ? [value] : [];

/** A file picker that also takes a dropped file. It lists each chosen file with its size and a remove button. */
export function FileFieldInput({ field, value, aria, invalid, onChange }: FileFieldInputProps) {
    const input = useRef<HTMLInputElement>(null);
    const [over, setOver] = useState(false);
    const files = filesOf(value);
    const multiple = field.multiple === true;
    const full = multiple && files.length >= MAX_FILES;

    const add = async (chosen: File[]) => {
        if (chosen.length === 0) return;
        const read = await Promise.all((multiple ? chosen : chosen.slice(0, 1)).map((file) => readFile(field, file)));
        // A sixth file stays in the list, so the user sees the message for it.
        onChange(multiple ? [...files, ...read] : read[0]);
    };
    const remove = (index: number) => {
        const rest = files.filter((_, i) => i !== index);
        onChange(multiple ? rest : '');
        input.current?.focus();
    };
    const onDrop = (event: DragEvent) => {
        event.preventDefault();
        setOver(false);
        // The draft ignores an edit while a submission is in flight, as it does for typed input.
        void add([...event.dataTransfer.files]);
    };

    return (
        <div className="flex flex-col gap-2 min-w-0">
            <div
                data-testid="file-drop"
                className={`flex flex-wrap items-center gap-2 rounded-box border border-dashed p-3 text-sm ${
                    over ? 'border-primary bg-base-200' : invalid ? 'border-error' : 'border-base-300'
                }`}
                onDragOver={(event) => {
                    event.preventDefault();
                    setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={onDrop}
            >
                <input
                    {...aria}
                    ref={input}
                    type="file"
                    className={`file-input file-input-sm${invalid ? ' file-input-error' : ''}`}
                    accept={(field.accept ?? []).join(',')}
                    multiple={multiple}
                    disabled={full}
                    onChange={(event) => {
                        const chosen = [...(event.target.files ?? [])];
                        // So the user can choose the same file again after a remove.
                        event.target.value = '';
                        void add(chosen);
                    }}
                />
                <span className="text-base-content/60">or drop {multiple ? `up to ${MAX_FILES} files` : 'a file'} here</span>
            </div>
            {files.length > 0 && (
                <ul className="flex flex-col gap-1 text-sm" aria-label={`Chosen files for ${field.label}`}>
                    {files.map((file, index) => (
                        <li key={`${index}-${file.name}`} className="flex items-center gap-2 min-w-0">
                            <span className="truncate">{file.name}</span>
                            <span className="text-base-content/60 shrink-0">{sizeText(file.size)}</span>
                            <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                aria-label={`Remove ${file.name}`}
                                onClick={() => remove(index)}
                            >
                                Remove
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
