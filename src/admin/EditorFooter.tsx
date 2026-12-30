import { useLayoutEffect, useRef, type ReactNode } from "react";

type EditorFooterProps = {
  confirmDiscard: boolean;
  onCancel: () => void;
  onDiscard: () => void;
  disabled: boolean;
  children: ReactNode;
};

export function EditorFooter({
  confirmDiscard,
  onCancel,
  onDiscard,
  disabled,
  children,
}: EditorFooterProps) {
  const cancel = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (confirmDiscard) cancel.current?.focus();
  }, [confirmDiscard]);

  return (
    <>
      {confirmDiscard && (
        <span className="admin-discard-prompt" role="status">
          放弃未保存的更改？
        </span>
      )}
      <button
        ref={cancel}
        type="button"
        className="admin-btn"
        disabled={disabled}
        onClick={onCancel}
      >
        {confirmDiscard ? "继续编辑" : "取消"}
      </button>
      {confirmDiscard ? (
        <button
          type="button"
          className="admin-btn is-danger"
          disabled={disabled}
          onClick={onDiscard}
        >
          放弃更改
        </button>
      ) : children}
    </>
  );
}
