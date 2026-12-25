import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> };

export function IconButton({
  label,
  children,
  className = "",
  ...props
}: ButtonProps & { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex size-7 shrink-0 items-center justify-center rounded text-muted hover:bg-panel-strong hover:text-ink disabled:pointer-events-none disabled:opacity-40 ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

const variants = {
  primary: "bg-accent text-white hover:bg-[#163e6e]",
  danger: "bg-danger text-white hover:bg-[#8c211a]",
  quiet: "border border-line-strong bg-canvas hover:bg-panel",
};

export function Button({
  variant = "quiet",
  className = "",
  ...props
}: ButtonProps & { variant?: keyof typeof variants }) {
  return (
    <button
      type="button"
      className={`inline-flex h-9 items-center justify-center gap-2 rounded-md px-3.5 font-medium disabled:opacity-50 ${variants[variant]} ${className}`}
      {...props}
    />
  );
}
