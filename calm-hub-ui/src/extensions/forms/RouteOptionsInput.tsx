import { useEffect, useRef, useState } from 'react';
import { ExtensionContext, ExtensionFormField, ExtensionSummary } from '../../model/extensions.js';
import { useExtensionService } from '../ExtensionsContext.js';

export interface RouteOption {
    value: string;
    label: string;
    description?: string;
}

const MAX_OPTIONS = 50;
const WAIT_MS = 250;

const text = (value: unknown, max: number) => (typeof value === 'string' && value.length > 0 && value.length <= max ? value : undefined);

/** The options of a reply, `{ options: [{ value, label, description }] }`. Each entry that is not valid is left out. */
function routeOptions(reply: unknown): RouteOption[] {
    const options = typeof reply === 'object' && reply !== null ? (reply as { options?: unknown }).options : undefined;
    if (!Array.isArray(options)) return [];
    return options.slice(0, MAX_OPTIONS).flatMap((option: unknown) => {
        if (typeof option !== 'object' || option === null) return [];
        const { value, label, description } = option as Record<string, unknown>;
        const checked = { value: text(value, 1000), label: text(label, 200) };
        if (!checked.value || !checked.label) return [];
        return [{ value: checked.value, label: checked.label, description: text(description, 500) }];
    });
}

interface RouteOptionsInputProps {
    extension: ExtensionSummary;
    field: ExtensionFormField;
    id: string;
    value: string;
    /** The label of the value, from the block or an earlier choice. */
    label?: string;
    /** The form target, which fills the path of the route. Without it the field asks for one. */
    target?: ExtensionContext;
    aria: Record<string, unknown>;
    invalid: boolean;
    onChange: (value: string, label?: string) => void;
}

/**
 * A choice whose options come from a GET `readOnly` route. The UI calls it through the proxy as the user types, with
 * the text in the `query` parameter. The list shows each label; the field sends the value of the chosen option.
 */
export function RouteOptionsInput({ extension, field, id, value, label, target, aria, invalid, onChange }: RouteOptionsInputProps) {
    const service = useExtensionService();
    const [typed, setTyped] = useState<string>();
    const [options, setOptions] = useState<RouteOption[]>([]);
    const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
    // The text of the last search that ended, so the list does not say "No options match" before a search ran.
    const [searched, setSearched] = useState<string>();
    const [active, setActive] = useState(-1);
    const generation = useRef(0);
    // The parent builds a new target object on each render: key the request by its value, so a render does not abort it.
    const targetKey = target ? JSON.stringify(target) : undefined;
    const route = extension.routes.find((entry) => entry.id === field.optionsFrom?.route);
    const listId = `${id}-options`;
    const open = typed !== undefined;

    useEffect(() => {
        if (typed === undefined || !route || !field.optionsFrom || !targetKey) return;
        const context = JSON.parse(targetKey) as ExtensionContext;
        const run = ++generation.current;
        const abort = new AbortController();
        const timer = setTimeout(() => {
            setState('loading');
            service
                .call(extension.id, route, { ...context, [field.optionsFrom!.query]: typed }, abort.signal)
                .then((reply) => {
                    if (run !== generation.current || abort.signal.aborted) return;
                    setOptions(routeOptions(reply));
                    setActive(-1);
                    setSearched(typed);
                    setState('idle');
                })
                .catch(() => {
                    if (run !== generation.current || abort.signal.aborted) return;
                    setSearched(typed);
                    setState('failed');
                });
        }, WAIT_MS);
        return () => {
            clearTimeout(timer);
            abort.abort();
        };
    }, [typed, route, field.optionsFrom, targetKey, service, extension.id]);

    // The box shows the chosen value again: typed text that the user did not pick is not sent.
    const close = () => {
        setTyped(undefined);
        setOptions([]);
        setActive(-1);
        setSearched(undefined);
        setState('idle');
    };
    const choose = (option: RouteOption) => {
        onChange(option.value, option.label);
        close();
    };
    const shown = typed ?? (value ? (label ?? value) : '');

    return (
        <div className="relative min-w-0">
            <input
                {...aria}
                type="text"
                role="combobox"
                aria-expanded={open && options.length > 0}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
                autoComplete="off"
                className={`input w-full${invalid ? ' input-error' : ''}`}
                value={shown}
                placeholder={target ? 'Type to search' : 'Choose the target first'}
                disabled={!target}
                onChange={(event) => {
                    setTyped(event.target.value);
                    // The value changes only on a pick, or when the user empties the box.
                    if (!event.target.value && value) onChange('');
                }}
                onBlur={close}
                onKeyDown={(event) => {
                    // Escape, and Enter that submits the form, show the chosen value: the form sends that value.
                    if (open && (event.key === 'Escape' || (event.key === 'Enter' && active < 0))) {
                        close();
                        return;
                    }
                    if (!open || options.length === 0) return;
                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                        event.preventDefault();
                        const step = event.key === 'ArrowDown' ? 1 : -1;
                        setActive((current) => (current + step + options.length) % options.length);
                    } else if (event.key === 'Enter') {
                        event.preventDefault();
                        choose(options[active]);
                    }
                }}
            />
            {open && (
                <ul
                    id={listId}
                    role="listbox"
                    aria-label={field.label}
                    className="menu bg-base-100 rounded-box border border-base-300 mt-1 w-full max-h-60 overflow-auto flex-nowrap"
                >
                    {options.map((option, index) => (
                        <li key={option.value} id={`${listId}-${index}`} role="option" aria-selected={index === active}>
                            <button
                                type="button"
                                tabIndex={-1}
                                className={`flex flex-col items-start${index === active ? ' menu-active' : ''}`}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => choose(option)}
                            >
                                <span>{option.label}</span>
                                {option.description && <span className="text-xs text-base-content/60">{option.description}</span>}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <p role="status" className="text-xs text-base-content/60 min-h-4">
                {open && state === 'loading'
                    ? 'Searching…'
                    : open && state === 'failed' && searched === typed
                      ? 'The options could not load. Type again to retry.'
                      : open && options.length === 0 && typed !== '' && searched === typed
                        ? 'No options match.'
                        : ''}
            </p>
        </div>
    );
}
