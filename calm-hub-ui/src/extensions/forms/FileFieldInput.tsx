import { DragEvent, useEffect, useRef, useState } from 'react';
import { ExtensionFormField } from '../../model/extensions.js';
import { detectType, FieldValue, FormFile, MAX_FILES, sizeText } from './formRules.js';

interface FileFieldInputProps {
    field: ExtensionFormField;
    value: FieldValue;
    aria: Record<string, unknown>;
    invalid: boolean;
    /** While a submission is pending. The draft ignores the edit, so the field must not keep it either. */
    disabled: boolean;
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
export function FileFieldInput({ field, value, aria, invalid, disabled, onChange }: FileFieldInputProps) {
    const input = useRef<HTMLInputElement>(null);
    const [over, setOver] = useState(false);
    const files = filesOf(value);
    const multiple = field.multiple === true;
    const full = multiple && files.length >= MAX_FILES;
    // A read that ends after a newer choice, a remove or a reset of the draft is obsolete, so it changes nothing.
    const reads = useRef({ generation: 0, value, disabled });

    useEffect(() => {
        reads.current.disabled = disabled;
    }, [disabled]);

    useEffect(() => {
        // A change that this field did not make, such as the reset after a success.
        if (value !== reads.current.value) reads.current.generation += 1;
        reads.current.value = value;
    }, [value]);
    useEffect(() => {
        const current = reads.current;
        // A discard or a retarget remounts the field.
        return () => {
            current.generation += 1;
        };
    }, []);

    const set = (next: FieldValue) => {
        reads.current.value = next;
        onChange(next);
    };
    const add = async (chosen: File[]) => {
        if (chosen.length === 0 || reads.current.disabled) return;
        // For one file, the latest choice wins. Several files add to the list.
        const generation = multiple ? reads.current.generation : ++reads.current.generation;
        const read = await Promise.all((multiple ? chosen : chosen.slice(0, 1)).map((file) => readFile(field, file)));
        if (generation !== reads.current.generation || reads.current.disabled) return;
        // Added to the value at this time, not to the files when the read started. A sixth file stays in the list, so
        // the user sees the message for it.
        set(multiple ? [...filesOf(reads.current.value), ...read] : read[0]);
    };
    const remove = (index: number) => {
        reads.current.generation += 1;
        const rest = filesOf(reads.current.value).filter((_, i) => i !== index);
        set(multiple ? rest : '');
        input.current?.focus();
    };
    const onDrop = (event: DragEvent) => {
        event.preventDefault();
        setOver(false);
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
                    if (!disabled) setOver(true);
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
