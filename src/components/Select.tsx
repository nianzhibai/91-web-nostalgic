import type { ReactNode } from "react";
import * as RadixSelect from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import "@/styles/select.css";

export type SelectOption<V extends string = string> = {
  value: V;
  label: ReactNode;
  disabled?: boolean;
};

type SelectProps<V extends string> = {
  value: V;
  options: readonly SelectOption<V>[];
  onValueChange: (value: V) => void;
  /** Shown when `value` matches no option, e.g. a choice that is no longer offered. */
  placeholder?: ReactNode;
  disabled?: boolean;
  size?: "md" | "sm";
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
};

/**
 * A themed single-choice dropdown. Radix item values cannot be empty strings,
 * so options are keyed by position and callers keep their own value type,
 * including "" for choices such as "all" or "none".
 */
export function Select<V extends string>({
  value,
  options,
  onValueChange,
  placeholder,
  disabled = false,
  size = "md",
  className,
  id,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
}: SelectProps<V>) {
  const selectedIndex = options.findIndex((option) => option.value === value);

  return (
    <RadixSelect.Root
      value={selectedIndex === -1 ? "" : String(selectedIndex)}
      onValueChange={(key) => {
        const option = options[Number(key)];
        if (option) onValueChange(option.value);
      }}
      disabled={disabled}
    >
      <RadixSelect.Trigger
        id={id}
        className={`select-trigger select-trigger--${size}${className ? ` ${className}` : ""}`}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid || undefined}
      >
        <span className="select-trigger__value">
          <RadixSelect.Value placeholder={placeholder} />
        </span>
        <RadixSelect.Icon className="select-trigger__icon">
          <ChevronDown size={size === "sm" ? 14 : 15} aria-hidden="true" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          className={`select-content select-content--${size}`}
          position="popper"
          sideOffset={6}
          collisionPadding={12}
        >
          <RadixSelect.Viewport className="select-content__viewport">
            {options.map((option, index) => (
              <RadixSelect.Item
                key={index}
                value={String(index)}
                disabled={option.disabled}
                className="select-item"
              >
                <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
                <RadixSelect.ItemIndicator className="select-item__indicator">
                  <Check size={14} aria-hidden="true" />
                </RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
