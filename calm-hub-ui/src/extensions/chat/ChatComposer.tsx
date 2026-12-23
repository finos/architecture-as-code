import { FormEvent, KeyboardEvent, useId, useState } from 'react';
import { IoSendOutline, IoStopCircleOutline } from 'react-icons/io5';
import { ChatAttachment, ChatAttachmentRules, ChatContext } from '../../model/extensions.js';
import { ChatAttachments } from './ChatAttachments.js';
import { attachmentsError, contextLabel, MAX_MESSAGE_CHARS } from './chatSession.js';

interface ChatComposerProps {
    title: string;
    providerName: string;
    question: string;
    onQuestionChange: (text: string) => void;
    busy: boolean;
    offeredContext?: ChatContext;
    shareContext: boolean;
    onShareContext: (share: boolean) => void;
    onSend: (question: string, files: ChatAttachment[]) => void;
    onStop: () => void;
    followUp?: boolean;
    /** The files that the chat entry takes. Without them, there is no attach button. */
    attachments?: ChatAttachmentRules;
    files?: ChatAttachment[];
    onFilesChange?: (files: ChatAttachment[]) => void;
    /** Whether Hub applies the proposals of this conversation. Without it, there is no Apply changes box (#4108). */
    applyChanges?: boolean;
    onApplyChanges?: (apply: boolean) => void;
}

/** The message box, the choice to share the offered resource, and Send or Stop. */
export function ChatComposer({
    title,
    providerName,
    question,
    onQuestionChange,
    busy,
    offeredContext,
    shareContext,
    onShareContext,
    onSend,
    onStop,
    followUp = false,
    attachments,
    files = [],
    onFilesChange,
    applyChanges,
    onApplyChanges,
}: ChatComposerProps) {
    const inputId = useId();
    const shareId = useId();
    const applyId = useId();
    const errorId = useId();
    const attached = attachments && onFilesChange ? files : [];
    const [reading, setReading] = useState(false);
    const refused = attachments !== undefined && (reading || attachmentsError(attachments, attached) !== undefined);
    const submit = (event?: FormEvent) => {
        event?.preventDefault();
        if (busy || !question.trim() || refused) return;
        onSend(question, attached);
        onQuestionChange('');
        onFilesChange?.([]);
    };
    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
    };
    return (
        <form className="rounded-xl border border-base-300 bg-base-100 p-3 flex flex-col gap-3" onSubmit={submit}>
            <label htmlFor={inputId} className="sr-only">
                Message to {title}
            </label>
            <textarea
                id={inputId}
                className="textarea textarea-bordered w-full min-h-20"
                placeholder={followUp ? 'Ask a follow-up…' : 'Ask about architectures, patterns or their dependencies…'}
                maxLength={MAX_MESSAGE_CHARS}
                value={question}
                onChange={(event) => onQuestionChange(event.target.value)}
                onKeyDown={onKeyDown}
            />
            {attachments && onFilesChange && (
                <ChatAttachments
                    rules={attachments}
                    files={attached}
                    onChange={onFilesChange}
                    onReading={setReading}
                    disabled={busy}
                    errorId={errorId}
                />
            )}
            <div className="flex flex-wrap items-center gap-3 justify-between">
                {offeredContext ? (
                    <label htmlFor={shareId} className="flex items-start gap-2 text-sm min-w-0 flex-1 cursor-pointer">
                        <input
                            id={shareId}
                            type="checkbox"
                            className="checkbox checkbox-sm mt-0.5"
                            checked={shareContext}
                            onChange={(event) => onShareContext(event.target.checked)}
                        />
                        <span className="wrap-anywhere">
                            Share <span className="font-medium">{contextLabel(offeredContext)}</span>
                            {offeredContext.selectedElement && (
                                <>
                                    {' '}
                                    and node <span className="font-medium">{offeredContext.selectedElement}</span>
                                </>
                            )}{' '}
                            with {providerName}
                        </span>
                    </label>
                ) : (
                    <span className="text-sm text-base-content/60">
                        {followUp
                            ? 'Continue this conversation'
                            : 'Nothing is shared. Open the chat from a namespace or an architecture to offer it.'}
                    </span>
                )}
                {applyChanges !== undefined && onApplyChanges && (
                    <label htmlFor={applyId} className="flex items-start gap-2 text-sm cursor-pointer">
                        <input
                            id={applyId}
                            type="checkbox"
                            className="checkbox checkbox-sm mt-0.5"
                            checked={applyChanges}
                            onChange={(event) => onApplyChanges(event.target.checked)}
                        />
                        <span>Apply changes</span>
                    </label>
                )}
                {busy ? (
                    <button type="button" className="btn btn-outline btn-sm gap-2" onClick={onStop}>
                        <IoStopCircleOutline className="h-4 w-4" aria-hidden="true" />
                        Stop
                    </button>
                ) : (
                    <button type="submit" className="btn btn-primary btn-sm gap-2" disabled={!question.trim() || refused}>
                        <IoSendOutline className="h-4 w-4" aria-hidden="true" />
                        Send
                    </button>
                )}
            </div>
        </form>
    );
}
