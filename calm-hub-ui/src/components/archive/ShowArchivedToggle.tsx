interface ShowArchivedToggleProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** Off by default. Archived entries stay readable by their id, so showing them is only a list filter (#2856). */
export function ShowArchivedToggle({ checked, onChange }: ShowArchivedToggleProps) {
    return (
        <label className="flex items-center gap-2 cursor-pointer text-[13px] whitespace-nowrap">
            <input
                type="checkbox"
                className="toggle toggle-sm"
                checked={checked}
                onChange={(event) => onChange(event.target.checked)}
            />
            <span>Show archived</span>
        </label>
    );
}
