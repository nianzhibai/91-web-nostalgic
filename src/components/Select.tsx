import type { ReactNode } from "react";
import { Select as BaseSelect } from "@base-ui/react/select";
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
 * A themed single-choice dropdown. Base UI treats an empty-string value as no
 * selection, so options are keyed by position and callers keep their own value
 * type, including "" for choices such as "all" or "none".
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
  const items = options.map((option, index) => ({ value: String(index), label: option.label }));

  return (
    <BaseSelect.Root<string>
      value={selectedIndex === -1 ? null : String(selectedIndex)}
      items={items}
      onValueChange={(key) => {
        const option = key === null ? undefined : options[Number(key)];
        if (option) onValueChange(option.value);
      }}
      disabled={disabled}
    >
      <BaseSelect.Trigger
        id={id}
        className={`select-trigger select-trigger--${size}${className ? ` ${className}` : ""}`}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid || undefined}
      >
        <BaseSelect.Value className="select-trigger__value" placeholder={placeholder} />
        <BaseSelect.Icon className="select-trigger__icon">
          <ChevronDown size={size === "sm" ? 14 : 15} aria-hidden="true" />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner
          className="select-positioner"
          alignItemWithTrigger={false}
          sideOffset={6}
          collisionPadding={12}
        >
          <BaseSelect.Popup className={`select-content select-content--${size}`}>
            <BaseSelect.List className="select-content__viewport">
              {options.map((option, index) => (
                <BaseSelect.Item
                  key={index}
                  value={String(index)}
                  disabled={option.disabled}
                  className="select-item"
                >
                  <BaseSelect.ItemText>{option.label}</BaseSelect.ItemText>
                  <BaseSelect.ItemIndicator className="select-item__indicator">
                    <Check size={14} aria-hidden="true" />
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
