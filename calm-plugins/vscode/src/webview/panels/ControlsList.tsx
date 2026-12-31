import React, { useState } from 'react';
import { SyncedInput } from './SyncedField';
import { useRows } from './use-rows';
import { nameRefusal } from './name-refusal';
import { decisionNaming } from '../transforms/relationship-type';
import type { RequirementPropertyDef } from '../../extension/services/requirement-parser';
import { isControlCurie } from '../../extension/services/control-curie';
import { notifyOpenControlInHub } from '../stores/sync-bridge';
import { useCanvasStore, refuseEdit } from '../stores/canvas-store';
import {
    type ControlEntry,
    getPropertyValue,
    getRequirementUrl,
    getResolvedRequirement,
    setPropertyValue,
    hasConfigUrl,
    newControl,
    canSetValue,
    requirementsOf,
} from './control-metadata';

interface ControlsListProps {
    controls: Record<string, ControlEntry> | undefined;
    onUpdate: (controls: Record<string, ControlEntry>) => void;
    readonly?: boolean;
    expandControl?: string | null;
    onBrowseControls?: () => void;
    /** The element that has the controls. A card of one element keeps no typed name for another. */
    owner?: string;
}

function isEnumProperty(def: RequirementPropertyDef): boolean {
    return def.type === 'enum' || Array.isArray(def.allowedValues);
}

/** Coerce a raw input string back to the native type declared by the property. */
export function coerceValue(def: RequirementPropertyDef, raw: string): unknown {
    if (raw === '') return undefined;
    if (def.type === 'boolean') return raw === 'true';
    if (def.type === 'number' || def.type === 'integer') {
        const n = Number(raw);
        return Number.isNaN(n) ? undefined : n;
    }
    if (isEnumProperty(def) && def.allowedValues) {
        const match = def.allowedValues.find((v) => String(v) === raw);
        return match ?? raw;
    }
    return raw;
}

export function ControlsList({ controls, onUpdate, readonly = false, expandControl = null, onBrowseControls, owner = '' }: ControlsListProps) {
    const [sectionExpanded, setSectionExpanded] = useState(false);
    const resolvedRequirements = useCanvasStore((s) => s.resolvedRequirements);
    const [expandedControls, setExpandedControls] = useState<Set<string>>(new Set());
    const [lastExpand, setLastExpand] = useState<string | null>(null);

    if (expandControl !== lastExpand) {
        setLastExpand(expandControl);
        if (expandControl) {
            setSectionExpanded(true);
            setExpandedControls(new Set([expandControl]));
        }
    }

    const entries = Object.entries(controls ?? {});
    const count = entries.length;

    const toggleControl = (key: string) => {
        const next = new Set(expandedControls);
        if (next.has(key)) next.delete(key); else next.add(key);
        setExpandedControls(next);
    };

    const handleValueInput = (key: string, value: string) => {
        const updated = { ...(controls ?? {}) };
        const ctrl = { ...updated[key] };
        const reqs = [...(ctrl.requirements ?? [])];
        if (reqs.length === 0) reqs.push({ 'requirement-url': '' });
        reqs[0] = { ...reqs[0], config: { value } };
        ctrl.requirements = reqs;
        updated[key] = ctrl;
        onUpdate(updated);
    };

    const { rows, rename } = useRows(Object.keys(controls ?? {}), owner);

    const handleRemove = (key: string) => {
        const decision = decisionNaming(useCanvasStore.getState().documentText, key, ['controls']);
        if (decision !== undefined) {
            refuseEdit(`the decision "${decision}" names the control "${key}", so it cannot be deleted here`);
            return;
        }
        const u = { ...(controls ?? {}) };
        delete u[key];
        onUpdate(u);
    };
    /** False when the name stays as it was. */
    const handleRename = (oldKey: string, newKey: string): boolean => {
        const trimmed = newKey.trim();
        if (newKey === oldKey || trimmed === oldKey) return false;
        const existing = controls ?? {};
        const decision = decisionNaming(useCanvasStore.getState().documentText, oldKey, ['controls']);
        const refusal = decision !== undefined
            ? `the decision "${decision}" names the control "${oldKey}", so its name cannot change here`
            : nameRefusal(trimmed, existing);
        if (refusal) {
            refuseEdit(refusal);
            return false;
        }
        rename(oldKey, trimmed);
        const updated: Record<string, ControlEntry> = {};
        for (const [k, v] of Object.entries(existing)) {
            if (k === oldKey) updated[trimmed] = v;
            else updated[k] = v;
        }
        onUpdate(updated);
        setExpandedControls((prev) => {
            const next = new Set(prev);
            if (next.has(oldKey)) { next.delete(oldKey); next.add(trimmed); }
            return next;
        });
        return true;
    };
    const handleAdd = () => {
        const key = `custom-control-${Date.now()}`;
        onUpdate({ ...(controls ?? {}), [key]: newControl() });
        setExpandedControls(new Set([...expandedControls, key]));
        setSectionExpanded(true);
    };

    const getConfigValue = (ctrl: ControlEntry): string => (ctrl?.requirements?.[0]?.config?.value as string) ?? '';
    const getResolved = (ctrl: ControlEntry) => getResolvedRequirement(ctrl, resolvedRequirements);
    /** The name that the requirement of a control gives it, when the control has another. */
    const requirementName = (ctrl: ControlEntry, key: string): string | undefined => {
        const name = getResolved(ctrl)?.identity.name;
        return name && name !== key ? name : undefined;
    };
    const getProperties = (ctrl: ControlEntry): Record<string, RequirementPropertyDef> | null =>
        getResolved(ctrl)?.properties ?? null;

    const handlePropInput = (key: string, propName: string, def: RequirementPropertyDef, raw: string) => {
        const current = controls?.[key];
        if (!current) return;
        onUpdate({ ...controls, [key]: setPropertyValue(current, propName, coerceValue(def, raw)) });
    };

    return (
        <div style={{ borderTop: '1px solid var(--calm-border)' }}>
            <button type="button" onClick={() => setSectionExpanded(!sectionExpanded)} style={toggleStyle}>
                <span style={{ fontSize: '8px', display: 'inline-block', transform: sectionExpanded ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }}>&#9654;</span>
                <span style={{ fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', color: 'var(--calm-fg-muted)' }}>
                    Controls <span style={{ padding: '1px 6px', borderRadius: '8px', fontSize: '10px', fontWeight: 700, background: 'var(--calm-badge-bg)', color: 'var(--calm-badge-fg)', marginLeft: '6px' }}>{count}</span>
                </span>
            </button>

            {sectionExpanded && (
                <div style={{ padding: '0 14px 10px' }}>
                    {entries.length === 0 && <p style={{ fontSize: '11px', color: 'var(--calm-fg-muted)', fontStyle: 'italic' }}>No controls defined</p>}
                    {rows.map(({ id, name: key }) => {
                        const control = controls?.[key];
                        if (!control) return null;
                        const properties = getProperties(control);
                        const configUrlLocked = hasConfigUrl(control);
                        const writable = canSetValue(control);
                        const invalid = <p style={{ fontSize: '11px', color: 'var(--calm-fg-muted)', margin: 0, fontStyle: 'italic' }}>The requirements of this control are not valid. Edit them in the text editor.</p>;
                        const isExpanded = expandedControls.has(key);
                        return (
                            <div key={`${owner}:${id}`} style={{ border: '1px solid var(--calm-border)', borderRadius: '4px', marginBottom: '4px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', background: 'var(--calm-bg-secondary)' }}>
                                    <button type="button" onClick={() => toggleControl(key)} style={{ display: 'flex', alignItems: 'center', gap: '5px', flex: readonly ? 1 : 0, padding: '6px 8px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--calm-fg)', flexShrink: 0 }}>
                                        <span style={{ fontSize: '7px', display: 'inline-block', transform: isExpanded ? 'rotate(90deg)' : 'none' }}>&#9654;</span>
                                        {readonly && <span style={{ fontSize: '11px', fontWeight: 600, fontFamily: 'monospace' }}>{key}</span>}
                                    </button>
                                    {!readonly && (
                                        <SyncedInput
                                            type="text"
                                            value={key}
                                            onBlur={(e) => { if (!handleRename(key, e.target.value)) e.target.value = key; }}
                                            style={{ flex: 1, fontSize: '11px', fontWeight: 600, fontFamily: 'monospace', color: 'var(--calm-fg)', background: 'transparent', border: 'none', outline: 'none', padding: '4px 0', minWidth: 0 }}
                                        />
                                    )}
                                    {requirementName(control, key) && <span style={requirementNameStyle} title="Name of the requirement">{requirementName(control, key)}</span>}
                                    {!readonly && <button type="button" onClick={() => handleRemove(key)} style={{ width: '20px', height: '20px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--calm-fg-muted)', fontSize: '14px' }}>&times;</button>}
                                </div>
                                {isExpanded && (
                                    <div style={{ padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px', background: 'var(--calm-bg)' }}>
                                        {configUrlLocked && (
                                            <p style={configLockedNoteStyle}>Uses <code>config-url</code> — remove it to edit inline values.</p>
                                        )}
                                        {properties && !writable && invalid}
                                        {properties ? (
                                            Object.keys(properties).length === 0 ? (
                                                <p style={{ fontSize: '11px', color: 'var(--calm-fg-muted)', margin: 0, fontStyle: 'italic' }}>No configurable properties.</p>
                                            ) : (
                                                Object.entries(properties).map(([propName, def]) => (
                                                    <PropertyField
                                                        key={propName}
                                                        propName={propName}
                                                        def={def}
                                                        value={getPropertyValue(control, propName)}
                                                        readonly={readonly || configUrlLocked || !writable}
                                                        controlKey={key}
                                                        onPropInput={handlePropInput}
                                                    />
                                                ))
                                            )
                                        ) : getRequirementUrl(control) ? (
                                            // The fields come from the requirement. Until it resolves (or if the Hub is
                                            // offline), a free Value box would replace the whole config, so none is shown.
                                            <p style={{ fontSize: '11px', color: 'var(--calm-fg-muted)', margin: 0, fontStyle: 'italic' }}>Requirement not resolved. Its fields appear once it loads.</p>
                                        ) : !writable ? (
                                            invalid
                                        ) : configUrlLocked ? null : (
                                            <div>
                                                <span style={fieldLabelStyle}>Value</span>
                                                {readonly ? (
                                                    <p style={{ fontSize: '11px', color: 'var(--calm-fg-muted)', margin: 0 }}>{getConfigValue(control) || '— not configured —'}</p>
                                                ) : (
                                                    <SyncedInput type="text" value={getConfigValue(control)} onChange={(e) => handleValueInput(key, e.target.value)} placeholder="Enter value..." style={ctrlInputStyle} />
                                                )}
                                            </div>
                                        )}
                                        {control.description && <p style={{ fontSize: '10px', color: 'var(--calm-fg-muted)', margin: 0, fontStyle: 'italic' }}>{control.description}</p>}
                                        {requirementsOf(control).some((req) => typeof req['requirement-url'] === 'string' && req['requirement-url']) && (
                                            <div>
                                                <span style={fieldLabelStyle}>Requirement</span>
                                                {requirementsOf(control).map((req, idx) => {
                                                    const url = req['requirement-url'];
                                                    if (!url || typeof url !== 'string') return null;
                                                    const hubRef = isControlCurie(url);
                                                    return hubRef
                                                        ? <button key={idx} type="button" onClick={() => notifyOpenControlInHub(url, control.hubIdentity)} style={{ display: 'block', fontSize: '10px', fontFamily: 'monospace', color: 'var(--calm-link)', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', textDecoration: 'underline dotted', padding: 0 }}>{url} ↗</button>
                                                        : <span key={idx} style={{ display: 'block', fontSize: '10px', fontFamily: 'monospace', color: 'var(--calm-fg-muted)', padding: 0 }}>{url}</span>;
                                                })}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    {!readonly && (
                        <div style={{ display: 'flex', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
                            <button type="button" onClick={handleAdd} style={addControlBtnStyle}>+ Add Control</button>
                            {onBrowseControls && <button type="button" onClick={onBrowseControls} style={addControlBtnStyle}>Browse Controls…</button>}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

/** Renders the correct input for a single requirement property by its declared type. */
function PropertyField({ controlKey, propName, def, value, readonly, onPropInput }: Readonly<{
    controlKey: string;
    propName: string;
    def: RequirementPropertyDef;
    value: unknown;
    readonly: boolean;
    onPropInput: (key: string, propName: string, def: RequirementPropertyDef, raw: string) => void;
}>) {
    const onChange = (raw: string) => onPropInput(controlKey, propName, def, raw);
    const display = value === undefined || value === null ? '' : String(value);

    let input: React.ReactNode;
    if (readonly) {
        input = <p style={{ fontSize: '11px', color: 'var(--calm-fg-muted)', margin: 0 }}>{display || '— not configured —'}</p>;
    } else if (def.type === 'boolean') {
        // Three-state so a required boolean can be left explicitly unset.
        input = (
            <select value={display} onChange={(e) => onChange(e.target.value)} style={ctrlInputStyle}>
                <option value="">— Select —</option>
                <option value="true">true</option>
                <option value="false">false</option>
            </select>
        );
    } else if (isEnumProperty(def)) {
        input = (
            <select value={display} onChange={(e) => onChange(e.target.value)} style={ctrlInputStyle}>
                <option value="">— Select —</option>
                {def.allowedValues?.map((opt) => <option key={String(opt)} value={String(opt)}>{String(opt)}</option>)}
            </select>
        );
    } else if (def.type === 'number' || def.type === 'integer') {
        input = <SyncedInput type="number" step={def.type === 'integer' ? 1 : 'any'} value={display} onChange={(e) => onChange(e.target.value)} style={ctrlInputStyle} />;
    } else {
        input = <SyncedInput type="text" value={display} onChange={(e) => onChange(e.target.value)} placeholder={def.pattern ? `Pattern: ${def.pattern}` : 'Enter value...'} style={ctrlInputStyle} />;
    }

    return (
        <div>
            <span style={fieldLabelStyle}>{propName}{def.required && <span style={{ color: '#dc2626' }}> *</span>}</span>
            {input}
            {def.description && <p style={helpTextStyle}>{def.description}</p>}
        </div>
    );
}

const toggleStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '6px', width: '100%', padding: '10px 14px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--calm-fg)' };
const fieldLabelStyle: React.CSSProperties = { fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.3px', color: 'var(--calm-fg-muted)', display: 'block', marginBottom: '3px' };
const ctrlInputStyle: React.CSSProperties = { height: '26px', padding: '0 7px', fontSize: '11px', color: 'var(--calm-fg)', background: 'var(--calm-bg-input)', border: '1px solid var(--calm-border-input)', borderRadius: '3px', outline: 'none', width: '100%', boxSizing: 'border-box' };
const helpTextStyle: React.CSSProperties = { fontSize: '10px', color: 'var(--calm-fg-muted)', margin: '2px 0 0', fontStyle: 'italic' };
const requirementNameStyle: React.CSSProperties = { fontSize: '10px', color: 'var(--calm-fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '45%', marginRight: '4px' };
const configLockedNoteStyle: React.CSSProperties = { fontSize: '10px', color: '#92400e', background: '#fef3c7', border: '1px solid #fde68a', borderRadius: '4px', padding: '4px 6px', margin: 0 };
const addControlBtnStyle: React.CSSProperties = { padding: '4px 8px', fontSize: '11px', color: 'var(--calm-link)', background: 'none', border: '1px dashed var(--calm-link)', borderRadius: '4px', cursor: 'pointer' };
