interface ValueTableProps {
    header: string;
    values: string[];
    callback: (value: string) => void;
    currentValue: string | undefined;
}

export function ValueTable({ header, values, callback, currentValue }: ValueTableProps) {
    return (
        <div className="border border-base-300 rounded-lg grow overflow-hidden">
            <div className="p-5">
                <b>{header}</b>
            </div>
            <hr className="border-base-300" />
            <div>
                {values.map((value) => {
                    let styles =
                        'block w-full h-fit p-5 text-left hover:bg-base-200 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary';

                    if (currentValue === value) {
                        styles = styles + ' bg-base-200';
                    }

                    return (
                        <button
                            key={value}
                            type="button"
                            className={styles}
                            aria-pressed={currentValue === value}
                            onClick={() => callback(value)}
                        >
                            {value}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
