import { useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Tooltip } from "@/components/Tooltip";

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

export function PasswordInput({ className, ...props }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="admin-password-input">
      <input
        {...props}
        type={visible ? "text" : "password"}
        className={className}
      />
      <Tooltip label={visible ? "隐藏密码" : "显示密码"}>
        <button
          type="button"
          className="admin-password-input__toggle"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "隐藏密码" : "显示密码"}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </Tooltip>
    </div>
  );
}
