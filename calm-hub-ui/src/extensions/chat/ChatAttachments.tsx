import { useEffect, useId, useRef } from 'react';
import { IoAttachOutline } from 'react-icons/io5';
import { ChatAttachment, ChatAttachmentRules } from '../../model/extensions.js';
import { readFile, sizeText } from '../forms/formRules.js';
import { attachmentsError } from './chatSession.js';

interface ChatAttachmentsProps {
    rules: ChatAttachmentRules;
    files: ChatAttachment[];
    onChange: (files: ChatAttachment[]) => void;
    /** True while a chosen file is being read, so the composer does not send the message without it. */
    onReading: (reading: boolean) => void;
    disabled: boolean;
    errorId: string;
}

/** The attach button and the files of the next message, each with its size and a remove button. */
export function ChatAttachments({ rules, files, onChange, onReading, disabled, errorId }: ChatAttachmentsProps) {
    const input = useRef<HTMLInputElement>(null);
    const inputId = useId();
    const max = rules.max ?? 1;
    // A read that ends after a send, a new conversation or a remount is obsolete, so it changes nothing.
    const reads = useRef({ generation: 0, pending: 0, value: files });

    useEffect(() => {
        // A change that this list did not make, such as the clear after a send or a new conversation.
        if (files !== reads.current.value) {
            reads.current.generation += 1;
            reads.current.pending = 0;
            onReading(false);
        }
        reads.current.value = files;
    }, [files, onReading]);
    useEffect(() => {
        const current = reads.current;
        return () => {
            current.generation += 1;
        };
    }, []);

    const set = (next: ChatAttachment[]) => {
        // Before the render, so a second read that ends first adds to this list, not to the one before it.
        reads.current.value = next;
        onChange(next);
    };
    const error = attachmentsError(rules, files);
    const add = async (chosen: File[]) => {
        if (chosen.length === 0) return;
        const generation = reads.current.generation;
        reads.current.pending += 1;
        onReading(true);
        // A file that cannot be read, such as one moved or an offline placeholder, gets no content, so it shows its error.
        const read = await Promise.all(
            chosen.map((file) => readFile(rules, file).catch(() => ({ name: file.name, type: file.type, size: file.size, content: '' })))
        );
        if (generation !== reads.current.generation) return;
        reads.current.pending -= 1;
        if (reads.current.pending === 0) onReading(false);
        set([...reads.current.value, ...read]);
    };
    const remove = (index: number) => {
        set(reads.current.value.filter((_, i) => i !== index));
        input.current?.focus();
    };
    return (
        <div className="flex flex-col gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={inputId} className={`btn btn-ghost btn-sm gap-2${disabled || files.length >= max ? ' btn-disabled' : ''}`}>
                    <IoAttachOutline className="h-4 w-4" aria-hidden="true" />
                    Attach
                </label>
                <input
                    id={inputId}
                    ref={input}
                    type="file"
                    className="sr-only"
                    accept={rules.accept.join(',')}
                    multiple={max > 1}
                    disabled={disabled || files.length >= max}
                    aria-describedby={error ? errorId : undefined}
                    onChange={(event) => {
                        const chosen = [...(event.target.files ?? [])];
                        // So the user can choose the same file again after a remove.
                        event.target.value = '';
                        void add(chosen);
                    }}
                />
                <span className="text-xs text-base-content/60">
                    Up to {max} {max === 1 ? 'file' : 'files'}
                    {rules.maxBytes !== undefined && <> of at most {sizeText(rules.maxBytes)}</>}
                </span>
            </div>
            {files.length > 0 && (
                <ul className="flex flex-col gap-1 text-sm list-none p-0 m-0" aria-label="Attached files">
                    {files.map((file, index) => (
                        <li key={`${index}-${file.name}`} className="flex items-center gap-2 min-w-0">
                            <span className="truncate">{file.name}</span>
                            <span className="text-base-content/60 shrink-0">{sizeText(file.size)}</span>
                            <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                aria-label={`Remove ${file.name}`}
                                disabled={disabled}
                                onClick={() => remove(index)}
                            >
                                Remove
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {error && (
                <p id={errorId} role="alert" className="text-sm text-error m-0 wrap-anywhere">
                    {error}
                </p>
            )}
        </div>
    );
}
