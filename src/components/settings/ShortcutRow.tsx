import React, { useState, useEffect } from 'react';
import { ShortcutItem } from '../../types/settings';
import ToggleSwitch from './ToggleSwitch';

interface ShortcutRowProps {
  shortcut: ShortcutItem;
  allShortcuts: ShortcutItem[];
  onUpdate: (shortcut: ShortcutItem) => void;
}

const ShortcutRow: React.FC<ShortcutRowProps> = ({ shortcut, allShortcuts, onUpdate }) => {
  const [currentKey, setCurrentKey] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [conflict, setConflict] = useState<ShortcutItem | null>(null);

  // 双击 Ctrl 是固定全局手势，不作为可录制加速器，也不参与冲突检测
  const isDoubleCtrl = shortcut.name === 'edgeDockDoubleCtrl';
  const displayKey = isDoubleCtrl ? '双击 Ctrl' : (currentKey || shortcut.cmd.replace(/CommandOrControl/gi, 'Ctrl'));

  const capitalize = (str: string) => {
    if (!str) return str;
    return str.charAt(0).toUpperCase() + str.slice(1);
  };

  useEffect(() => {
    if (isDoubleCtrl || !currentKey) {
      setConflict(null);
      return;
    }

    const normalizedCurrentKey = currentKey.replace(/Ctrl/gi, 'CommandOrControl');
    const conflictShortcut = allShortcuts.find(s => 
      s.id !== shortcut.id && 
      s.cmd === normalizedCurrentKey
    );

    setConflict(conflictShortcut || null);
  }, [currentKey, shortcut.id, allShortcuts, isDoubleCtrl]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();

    // 中文输入法组合态（keyCode 229）不参与快捷键采集
    if (e.keyCode === 229 || e.nativeEvent.isComposing) return;

    const modifiers: string[] = [];
    if (e.ctrlKey || e.metaKey) modifiers.push('Ctrl');
    if (e.altKey) modifiers.push('Alt');
    if (e.shiftKey) modifiers.push('Shift');

    if (modifiers.length >= 3 || modifiers.length < 1) return;

    let key = e.key === ' ' ? 'Space' : capitalize(e.key);
    key = key.replace(/^Arrow/, '');

    if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) return;

    const newShortcut = [...modifiers, key].join('+');
    setCurrentKey(newShortcut);
  };

  const handleKeyUp = () => {
    if (currentKey && !conflict) {
      const cmdKey = currentKey.replace(/Ctrl/gi, 'CommandOrControl');
      const updatedShortcut = { ...shortcut, cmd: cmdKey };
      onUpdate(updatedShortcut);
      setIsEditing(false);
    } else if (conflict) {
      setCurrentKey('');
    } else {
      setCurrentKey('');
    }
  };

  const handleToggle = () => {
    const updatedShortcut = { ...shortcut, isOpen: shortcut.isOpen === 1 ? 0 : 1 };
    onUpdate(updatedShortcut);
  };

  return (
    <div className={`flex items-center justify-between py-2 px-4 hover:bg-menu-hover transition-colors ${isEditing ? 'bg-surface-secondary' : ''}`}>
      <div className="flex-1 min-w-0">
        <span className="text-sm text-content-primary">
          {shortcut.tag}
        </span>
      </div>
      <div className="w-48 mr-4">
        <input
          type="text"
          value={displayKey}
          readOnly={isDoubleCtrl}
          onChange={() => {}}
          onFocus={() => { if (isDoubleCtrl) return; setIsEditing(true); setCurrentKey(''); }}
          onKeyDown={isDoubleCtrl ? undefined : handleKeyDown}
          onKeyUp={isDoubleCtrl ? undefined : handleKeyUp}
          onBlur={() => setIsEditing(false)}
          title={isDoubleCtrl ? '固定手势：双击 Ctrl 唤出吸附窗口' : undefined}
          className={`w-full px-2 py-1 text-xs text-center border rounded-md transition-colors ${
            isEditing
              ? 'border-primary bg-surface-secondary outline-none'
              : conflict
                ? 'border-toast-error-border bg-toast-error-bg cursor-pointer'
                : isDoubleCtrl
                  ? 'border-content bg-surface cursor-default'
                  : 'border-content bg-surface cursor-pointer'
          } text-content-primary`}
          placeholder="按快捷键"
        />
        {conflict && (
          <div className="text-xs text-red-500 dark:text-red-400 mt-1 text-center">
            与"{conflict.tag}"冲突
          </div>
        )}
      </div>
      <ToggleSwitch
        checked={shortcut.isOpen === 1}
        onChange={handleToggle}
        disabled={!!conflict}
        label=""
      />
    </div>
  );
};

export default ShortcutRow;
