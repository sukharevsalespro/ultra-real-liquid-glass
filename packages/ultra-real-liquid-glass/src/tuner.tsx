'use client';

import { useContext, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { GlassContext, GlassProvider } from './core/provider';
import { resolveGlassOptions } from './core/options';
import { GROUPS } from './tuning-controls';
import type { Control, Tunable } from './tuning-controls';

export interface GlassTunerProps {
  children: ReactNode;
}

/** Adjust the provider defaults on the host site's actual backdrop. */
export function GlassTuner({ children }: GlassTunerProps) {
  const parent = useContext(GlassContext);
  const [overrides, setOverrides] = useState<Tunable>({});
  const output = useRef<HTMLTextAreaElement>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const current = resolveGlassOptions(parent, overrides);

  function change(key: keyof Tunable, value: string | number | boolean | undefined) {
    setCopyStatus('');
    setOverrides((previous) => {
      if (value !== undefined) return { ...previous, [key]: value };
      return Object.fromEntries(Object.entries(previous).filter(([option]) => option !== key));
    });
  }

  function field(control: Control) {
    const key = control.key;
    switch (control.kind) {
      case 'choice':
        return (
          <select value={current[control.key]} onChange={(e) => change(key, e.currentTarget.value || undefined)}>
            {control.choices.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        );
      case 'color':
        return (
          <input type="text" value={current[control.key] ?? ''} placeholder="Цвет темы"
            onChange={(e) => change(key, e.currentTarget.value || undefined)} />
        );
      case 'toggle':
        return <input type="checkbox" checked={current[control.key]} onChange={(e) => change(key, e.currentTarget.checked)} />;
      case 'number': {
        const value = current[control.key];
        return (
          <>
            <input type="range" min={control.min} max={control.max} step={control.step}
              value={value ?? control.min} onChange={(e) => {
                const number = e.currentTarget.valueAsNumber;
                change(key, control.auto && number === 0 ? undefined : number);
              }} />
            <span>{value === undefined ? 'Авто' : `${value}${control.unit ?? ''}`}</span>
          </>
        );
      }
    }
  }

  const jsx = `<GlassProvider {...${JSON.stringify(overrides, null, 2)}}>\n  {/* Ваши компоненты стекла */}\n</GlassProvider>`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(jsx);
      setCopyStatus('Скопировано');
    } catch {
      output.current?.focus();
      output.current?.select();
      setCopyStatus('Скопируйте выделенный код');
    }
  }

  return (
    <>
      <GlassProvider {...overrides}>{children}</GlassProvider>
      <details>
        <summary>Настроить стекло</summary>
        {GROUPS.map(({ title, controls }) => (
          <fieldset key={title}>
            <legend>{title}</legend>
            {controls.map((control) => (
              <div key={control.key}><label>{control.label} {field(control)}</label></div>
            ))}
          </fieldset>
        ))}
        <button type="button" onClick={() => { setOverrides({}); setCopyStatus(''); }}>Сбросить изменения</button>
        <label style={{ display: 'block' }}>JSX с текущими изменениями
          <textarea ref={output} readOnly value={jsx} rows={6} style={{ display: 'block', width: '100%' }}
            onFocus={(event) => event.currentTarget.select()} />
        </label>
        <button type="button" onClick={copy}>Скопировать JSX</button>
        <span role="status">{copyStatus}</span>
      </details>
    </>
  );
}
