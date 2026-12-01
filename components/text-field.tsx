const fieldClass =
  "w-full rounded-xl border border-white/15 bg-navy-950 px-3 text-paper placeholder:text-mist-dim";

export function TextField({
  id,
  label,
  name,
  type = "text",
  autoComplete,
  error,
  hint,
  defaultValue,
  multiline = false,
  rows = 4,
  required = true,
  min,
  max,
  step,
  inputMode,
}: {
  id: string;
  label: string;
  name: string;
  type?: string;
  autoComplete?: string;
  error?: string;
  hint?: string;
  defaultValue?: string;
  multiline?: boolean;
  rows?: number;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number | string;
  inputMode?: "decimal" | "text" | "numeric";
}) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-mist">
        {label}
      </label>
      {multiline ? (
        <textarea
          id={id}
          name={name}
          rows={rows}
          required={required}
          defaultValue={defaultValue}
          className={`${fieldClass} min-h-28 py-2`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
      ) : (
        <input
          id={id}
          name={name}
          type={type}
          inputMode={inputMode}
          autoComplete={autoComplete}
          required={required}
          min={min}
          max={max}
          step={step}
          defaultValue={defaultValue}
          className={`${fieldClass} h-11`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        />
      )}
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-mist-dim">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-orange-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function SelectField({
  id,
  label,
  name,
  defaultValue,
  error,
  options,
}: {
  id: string;
  label: string;
  name: string;
  defaultValue: string;
  error?: string;
  options: readonly { value: string; label: string }[];
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-mist">
        {label}
      </label>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue}
        required
        className="h-11 w-full rounded-xl border border-white/15 bg-navy-950 px-3 text-paper"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error ? (
        <p id={`${id}-error`} className="text-sm text-orange-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function FormNotice({ error, message }: { error?: string; message?: string }) {
  if (error) {
    return (
      <p className="rounded-xl bg-orange-500/15 px-3 py-2 text-sm text-orange-300" role="alert">
        {error}
      </p>
    );
  }
  if (message) {
    return (
      <p className="rounded-xl bg-electric-500/15 px-3 py-2 text-sm text-electric-300" role="status">
        {message}
      </p>
    );
  }
  return null;
}
