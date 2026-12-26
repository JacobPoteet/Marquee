// A row of buttons with one picked, for a setting with a few choices.
export function Choice<K extends string | number>({ options, value, label, onPick }: { options: { key: K; label: string }[]; value: K; label: string; onPick: (key: K) => void }) {
  return (
    <span className="wm-modes" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.key} type="button" className={`wm-mode${option.key === value ? " is-on" : ""}`} aria-pressed={option.key === value} onClick={() => option.key !== value && onPick(option.key)}>
          {option.label}
        </button>
      ))}
    </span>
  );
}
