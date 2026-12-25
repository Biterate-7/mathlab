import type { Ref, TextareaHTMLAttributes } from "react";

/** A single-paragraph field that wraps and grows with its text. */
export function AutoTextarea({
  className = "",
  value,
  ref,
  ...props
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value"> & {
  value: string;
  ref?: Ref<HTMLTextAreaElement>;
}) {
  const shared = "col-start-1 row-start-1 m-0 w-full resize-none overflow-hidden p-0 whitespace-pre-wrap break-words";
  return (
    <div className={`writing-surface grid ${className}`}>
      {/* An invisible copy of the text sets the height. */}
      <div aria-hidden className={`invisible ${shared}`}>
        {`${value || props.placeholder || ""} `}
      </div>
      <textarea ref={ref} rows={1} value={value} className={`bg-transparent ${shared}`} {...props} />
    </div>
  );
}
