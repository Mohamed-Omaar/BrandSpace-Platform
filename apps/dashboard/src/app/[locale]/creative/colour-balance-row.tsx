'use client';

import { useCallback, useId, useState } from 'react';
import { SegmentPill } from '@brandspace/ui';
import {
  COLOUR_BALANCE_ROLES,
  COLOUR_BALANCE_STEP,
  formatColourBalance,
  rebalanceColourBalance,
  sameColourBalance,
  type ColourBalance,
  type ColourBalanceRole,
} from '@brandspace/shared';
import { saveColourBalanceAction } from './actions';

/**
 * 4b (D-627) — THE IMAGE STUDIO'S COLOUR BALANCE ROW.
 *
 * AN APPROVED DESIGN-SYSTEM EXTENSION (CLAUDE.md §4.2; UI-FIDELITY-CONTRACT
 * §6.3.90): the prototype draws no such row. It is composed from what the
 * Studio already uses — the label (`bsp-lbl`), the segmented control of the
 * format and quality choices (`bsp-seg` + `SegmentPill`), the hint line
 * (`bsp-gen-hint`) and the small secondary button (`bsp-btn bsp-sm bsp-sec`)
 * — plus the brand's own colours as round swatches, as the Studio's identity
 * card already shows them, and one bar split in those colours.
 *
 * THE COLOURS ARE THE BRAND'S DATA, NEVER A LITERAL. They reach the CSS as
 * custom properties (`--bsp-cb-main`, … and `--bsp-cb-main-share`, …) set on
 * the row's element when it is attached, so no colour, size or inline style
 * is written into the markup (the style ratchet counts every inline style).
 *
 * THE SPLIT ALWAYS ADDS UP TO 100, in steps of 5: a preset is a valid split
 * from configuration, and moving a "Custom" slider rebalances the other two
 * with `rebalanceColourBalance` (deterministic, unit-tested). Native range
 * inputs: keyboard (arrows, Page Up/Down, Home/End), labelled, and drawn
 * right to left in Arabic by the browser itself.
 */

export interface ColourBalancePreset {
  readonly key: string;
  readonly split: ColourBalance;
  readonly recommended: boolean;
}

export interface ColourBalanceSetup {
  /** The brand's first three palette colours: main, second, accent. */
  readonly palette: readonly [string, string, string];
  readonly presets: readonly ColourBalancePreset[];
  /** The brand's own default, or null (the platform default applies). */
  readonly brandDefault: ColourBalance | null;
  /** The platform default from the `content` configuration. */
  readonly platformDefault: ColourBalance;
  readonly brandName: string;
  /** `brand.manage`: may save the brand's default. */
  readonly mayEdit: boolean;
}

export interface ColourBalanceLabels {
  readonly title: string;
  readonly hint: string;
  readonly presets: string;
  readonly custom: string;
  readonly recommended: string;
  readonly roles: Readonly<Record<ColourBalanceRole, string>>;
  /** With `{main}`, `{second}`, `{accent}`. */
  readonly preview: string;
  readonly save: string;
  readonly saved: string;
  readonly saveFailed: string;
  readonly saveDenied: string;
}

/** The split shown first: the brand's own default, else the platform's. */
export function initialColourBalance(setup: ColourBalanceSetup): ColourBalance {
  return setup.brandDefault ?? setup.platformDefault;
}

/** The preset a split is, or null (a custom split). */
export function presetOf(
  presets: readonly ColourBalancePreset[],
  value: ColourBalance,
): ColourBalancePreset | null {
  return presets.find((preset) => sameColourBalance(preset.split, value)) ?? null;
}

export function ColourBalanceRow({
  locale,
  brandId,
  setup,
  labels,
  value,
  onChange,
}: {
  readonly locale: string;
  readonly brandId: string;
  readonly setup: ColourBalanceSetup;
  readonly labels: ColourBalanceLabels;
  readonly value: ColourBalance;
  readonly onChange: (next: ColourBalance) => void;
}) {
  const id = useId();
  const [custom, setCustom] = useState(() => presetOf(setup.presets, value) === null);
  const [brandDefault, setBrandDefault] = useState<ColourBalance | null>(setup.brandDefault);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const selected = custom ? null : presetOf(setup.presets, value);

  /*
   * THE BRAND'S COLOURS AND THE SHARES, AS CUSTOM PROPERTIES on the row. A
   * callback ref runs on every commit, so the bar follows each move.
   */
  const paint = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      COLOUR_BALANCE_ROLES.forEach((role, index) => {
        node.style.setProperty(`--bsp-cb-${role}`, setup.palette[index] ?? '');
        node.style.setProperty(`--bsp-cb-${role}-share`, String(value[role]));
      });
    },
    [setup.palette, value],
  );

  const choose = (next: ColourBalance) => {
    setStatus(null);
    onChange(next);
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setStatus(null);
    try {
      const result = await saveColourBalanceAction({ locale, brandId, colourBalance: value });
      if (result.ok) {
        setBrandDefault(value);
        setStatus({ kind: 'ok', text: labels.saved });
      } else {
        setStatus({
          kind: 'error',
          text: result.code === 'FORBIDDEN' ? labels.saveDenied : labels.saveFailed,
        });
      }
    } catch {
      setStatus({ kind: 'error', text: labels.saveFailed });
    } finally {
      setSaving(false);
    }
  };

  const preview = labels.preview
    .replace('{main}', String(value.main))
    .replace('{second}', String(value.second))
    .replace('{accent}', String(value.accent));

  return (
    <div
      ref={paint}
      className="bsp-cb"
      role="group"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-hint`}
      data-testid="creative-colour-balance"
      data-value={formatColourBalance(value)}
    >
      <div className="bsp-gen-row">
        <span className="bsp-lbl" id={`${id}-title`}>
          {labels.title}
        </span>
        <ul className="bsp-cb-swatches" data-testid="creative-colour-balance-swatches">
          {COLOUR_BALANCE_ROLES.map((role, index) => (
            <li key={role} className="bsp-cb-swatch" data-role={role}>
              <span className="bsp-cb-dot" data-role={role} aria-hidden="true" />
              <span>
                {labels.roles[role]} <span className="bsp-ltr">{setup.palette[index]}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div
        className="bsp-seg bsp-gen-formats"
        role="group"
        aria-label={labels.presets}
        data-testid="creative-colour-balance-presets"
        data-value={selected?.key ?? 'custom'}
      >
        <SegmentPill selector='[aria-pressed="true"]' />
        {setup.presets.map((preset) => (
          <button
            key={preset.key}
            type="button"
            className="bsp-seg-item"
            aria-pressed={selected?.key === preset.key}
            data-value={preset.key}
            data-testid={`creative-colour-balance-preset-${preset.key}`}
            onClick={() => {
              setCustom(false);
              choose(preset.split);
            }}
          >
            {formatColourBalance(preset.split)}
            {preset.recommended ? (
              <span className="bsp-cb-rec"> · {labels.recommended}</span>
            ) : null}
          </button>
        ))}
        <button
          type="button"
          className="bsp-seg-item"
          aria-pressed={custom || selected === null}
          data-value="custom"
          data-testid="creative-colour-balance-custom"
          onClick={() => {
            setCustom(true);
            setStatus(null);
          }}
        >
          {labels.custom}
        </button>
      </div>

      <div
        className="bsp-cb-bar"
        role="img"
        aria-label={preview}
        data-testid="creative-colour-balance-bar"
      >
        {COLOUR_BALANCE_ROLES.map((role) => (
          <span
            key={role}
            className="bsp-cb-seg"
            data-role={role}
            data-share={value[role]}
            data-testid={`creative-colour-balance-bar-${role}`}
          />
        ))}
      </div>

      {custom || selected === null ? (
        <div className="bsp-cb-sliders" data-testid="creative-colour-balance-sliders">
          {COLOUR_BALANCE_ROLES.map((role, index) => (
            <div key={role} className="bsp-cb-slider">
              <label htmlFor={`${id}-${role}`} className="bsp-cb-slider-label">
                <span className="bsp-cb-dot" data-role={role} aria-hidden="true" />
                {labels.roles[role]} <span className="bsp-ltr">{setup.palette[index]}</span>
              </label>
              <input
                id={`${id}-${role}`}
                type="range"
                className="bsp-cb-range"
                min={0}
                max={100}
                step={COLOUR_BALANCE_STEP}
                value={value[role]}
                aria-valuetext={`${value[role]}%`}
                onChange={(event) =>
                  choose(rebalanceColourBalance(value, role, Number(event.target.value)))
                }
                data-testid={`creative-colour-balance-slider-${role}`}
              />
              <output
                htmlFor={`${id}-${role}`}
                className="bsp-cb-out"
                data-testid={`creative-colour-balance-value-${role}`}
              >
                {value[role]}%
              </output>
            </div>
          ))}
        </div>
      ) : null}

      <span id={`${id}-hint`} className="bsp-gen-hint">
        {labels.hint}
      </span>

      {setup.mayEdit ? (
        <div className="bsp-gen-row">
          <button
            type="button"
            className="bsp-btn bsp-sm bsp-sec"
            disabled={saving || (brandDefault !== null && sameColourBalance(brandDefault, value))}
            onClick={() => void save()}
            data-testid="creative-colour-balance-save"
          >
            {labels.save}
          </button>
          <span
            className={status?.kind === 'error' ? 'bsp-gen-hint bsp-cb-error' : 'bsp-gen-hint'}
            role="status"
            data-testid="creative-colour-balance-status"
          >
            {status?.text ?? ''}
          </span>
        </div>
      ) : null}
    </div>
  );
}
