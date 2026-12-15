import React, { useState } from 'react';

interface ToggleSwitchProps {
  enabled?: boolean;
  checked?: boolean;
  onChange: (enabled: boolean) => void;
  checkedLabel?: string;
  uncheckedLabel?: string;
  label?: string;
  disabled?: boolean;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  enabled,
  checked,
  onChange,
  checkedLabel = '开启',
  uncheckedLabel = '关闭',
  label,
  disabled = false,
}) => {
  const isChecked = checked ?? enabled ?? false;
  const text = label ?? (isChecked ? checkedLabel : uncheckedLabel);
  // 首次点击后才挂滑动动画类：避免首帧渲染（含异步回填的已开启状态）也播一次
  const [isSliding, setIsSliding] = useState(false);

  const handleToggle = () => {
    setIsSliding(true);
    onChange(!isChecked);
  };

  return (
    <div className="flex items-center gap-2 flex-shrink-0">
      <button
        type="button"
        onClick={handleToggle}
        disabled={disabled}
        className={`relative inline-flex items-center h-5 rounded-full w-9 transition-colors focus:outline-none focus:ring-1.5 focus:ring-offset-1.5 focus:ring-primary ${
          isChecked ? 'bg-switch-active-bg' : 'bg-switch-bg'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
      >
        <span
          className={`switch-thumb ${isChecked ? 'switch-thumb--on' : ''} ${
            isSliding ? (isChecked ? 'is-sliding-on' : 'is-sliding-off') : ''
          }`}
        />
      </button>
      {text && (
        <span className="text-xs text-content-secondary whitespace-nowrap">{text}</span>
      )}
    </div>
  );
};

export default ToggleSwitch;
