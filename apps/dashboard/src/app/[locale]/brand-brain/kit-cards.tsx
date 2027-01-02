'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { IMAGE_RULES_MAX, IMAGE_RULE_MAX_LENGTH, textReadableOn } from '@brandspace/shared';
import { LayoutSample, StyleSample } from '../../../components/image-samples';
import { SubmitButton } from '../../../components/pending-submit';
import { inLanguage, useT } from '../../../i18n/words-context';
import type { LookViewData } from './look-card';
import {
  addBrandImageRuleAction,
  removeBrandImageRuleAction,
  setBrandPhotoStyleAction,
} from './look-actions';

/**
 * THE BRAND KIT'S NEW CARDS (PR 4, D-635): the board at the top, the photo
 * styles, the image rules, the layouts, and how readable each colour is.
 *
 * NOTHING IS SCORED. The demo says "90% complete"; here the board names what is
 * missing, which is a fact, and says nothing when nothing is. Every change goes
 * through the one brand save and needs `brand.manage`; a reader without it sees
 * the values.
 */

interface Kit {
  readonly locale: string;
  readonly brandId: string;
  readonly canManage: boolean;
  readonly canGenerate: boolean;
}

const sampleColours = (palette: readonly string[]) => ({
  main: palette[0] ?? null,
  accent: palette[2] ?? null,
});

function generateHref(kit: Kit, params: Readonly<Record<string, string>> = {}): string {
  return `/${kit.locale}/creative?${new URLSearchParams({ brand: kit.brandId, ...params }).toString()}`;
}

function Head({ id, title, hint }: { id?: string; title: string; hint: string }) {
  return (
    <div className="bsp-kit-h">
      <h3 id={id}>{title}</h3>
      <span>{hint}</span>
    </div>
  );
}

function Fields({ kit }: { kit: Kit }) {
  return (
    <>
      <input type="hidden" name="locale" value={kit.locale} />
      <input type="hidden" name="brandId" value={kit.brandId} />
    </>
  );
}

// --------------------------------------------------------------- the top ---

export function KitTop({ look, ...kit }: Kit & { readonly look: LookViewData }) {
  const t = useT();
  const colours = sampleColours(look.palette);
  const on = look.photoStyles.filter((style) => style.on);
  const missing = [
    look.logo ? null : t('bb.kit.missing.logo'),
    look.darkLogo ? null : t('bb.kit.missing.darkLogo'),
    look.palette.length >= 3 ? null : t('bb.kit.missing.colours'),
    look.brandImageRules.length > 0 ? null : t('bb.kit.missing.rules'),
  ].filter((entry): entry is string => entry !== null);
  const logo = look.logo?.url ?? look.darkLogo?.url ?? null;
  return (
    <section className="bsp-card bsp-kit-top" data-testid="kit-top">
      <div className="bsp-kit-say">
        <h2>{t('bb.kit.title')}</h2>
        <p>{t('bb.kit.body')}</p>
        {missing.length > 0 ? (
          <p data-testid="kit-missing">
            {t('bb.kit.missing').replace('{list}', missing.join(t('creative.titleJoin')))}
          </p>
        ) : null}
        {kit.canGenerate ? (
          <Link href={generateHref(kit)} className="bsp-btn bsp-pur" data-testid="kit-generate">
            {t('bb.kit.generate')}
          </Link>
        ) : null}
      </div>
      <div className="bsp-kit-board" aria-hidden="true">
        {logo ? (
          <span className="bsp-kit-tile">
            <img src={logo} alt="" />
          </span>
        ) : (
          /* No logo yet: another of the brand's styles, never an empty box. */
          <span>{on[2] ? <StyleSample sample={on[2].sample} colours={colours} /> : null}</span>
        )}
        <span>{on[0] ? <StyleSample sample={on[0].sample} colours={colours} /> : null}</span>
        <span
          className="bsp-kit-board-h"
          // The same face the headline is drawn in, as the fonts card shows it.
          lang={kit.locale}
        >
          {inLanguage(kit.locale === 'ar' ? 'ar' : 'en', 'bb.look.sample.heading')}
        </span>
        <span>{on[1] ? <StyleSample sample={on[1].sample} colours={colours} /> : null}</span>
        <span>
          <Swatches palette={look.palette.slice(0, 4)} />
        </span>
      </div>
    </section>
  );
}

function Swatches({ palette }: { readonly palette: readonly string[] }) {
  const columns = palette.length > 1 ? 2 : 1;
  const rows = Math.max(1, Math.ceil(palette.length / columns));
  return (
    <svg
      className="bsp-kit-swatches"
      viewBox={`0 0 ${columns} ${rows}`}
      preserveAspectRatio="none"
      focusable="false"
    >
      {palette.map((colour, index) => (
        <rect
          key={`${colour}-${index}`}
          x={index % columns}
          y={Math.floor(index / columns)}
          // An odd last colour fills its row.
          width={index === palette.length - 1 && index % columns === 0 ? columns : 1}
          height="1"
          fill={colour}
        />
      ))}
    </svg>
  );
}

// ------------------------------------------------------- colours, checked ---

/**
 * CAN WORDS BE READ ON IT: the first three colours with white and with black
 * text, measured. Text on a brand colour is one of those two in this product.
 */
export function ColourPairs({ palette }: { readonly palette: readonly string[] }) {
  const t = useT();
  const roles = [
    t('creative.balance.main'),
    t('creative.balance.second'),
    t('creative.balance.accent'),
  ];
  const pairs = palette.slice(0, 3).flatMap((colour, index) => {
    const readable = textReadableOn(colour);
    if (!readable) return [];
    return (['white', 'black'] as const).map((text) => ({
      key: `${index}-${text}`,
      colour,
      role: roles[index]!,
      text,
      ok: readable[text],
    }));
  });
  if (pairs.length === 0) return null;
  return (
    <ul
      className="bsp-kit-pairs"
      aria-label={t('bb.kit.readability')}
      data-testid="look-colour-pairs"
    >
      {pairs.map((pair) => (
        <li key={pair.key} data-ok={pair.ok} data-testid={`look-colour-pair-${pair.key}`}>
          <svg viewBox="0 0 34 22" aria-hidden="true" focusable="false">
            <rect width="34" height="22" rx="11" fill={pair.colour} />
            <text x="17" y="15.5" textAnchor="middle" data-on={pair.text}>
              Aa
            </text>
          </svg>
          <span className="bs-sr-only">
            {t(pair.text === 'white' ? 'bb.kit.whiteOn' : 'bb.kit.blackOn').replace(
              '{role}',
              pair.role,
            )}
          </span>
          {t(pair.ok ? 'bb.kit.readable' : 'bb.kit.weak')}
        </li>
      ))}
    </ul>
  );
}

// ----------------------------------------------------------- photo styles ---

export function KitStyles({ look, ...kit }: Kit & { readonly look: LookViewData }) {
  const t = useT();
  const headingId = useId();
  const language = kit.locale === 'ar' ? 'ar' : 'en';
  const onCount = look.photoStyles.filter((style) => style.on).length;
  if (look.photoStyles.length === 0) return null;
  return (
    <section className="bsp-card bsp-kit-s" aria-labelledby={headingId} data-testid="kit-styles">
      <Head id={headingId} title={t('creative.style')} hint={t('bb.kit.stylesHint')} />
      <div className="bsp-kit-styles">
        {look.photoStyles.map((style) => {
          // The last one on cannot be turned off: Generate needs one.
          const last = style.on && onCount === 1;
          return (
            <div
              key={style.key}
              className="bsp-kit-style"
              data-on={style.on}
              data-testid={`kit-style-${style.key}`}
            >
              <StyleSample sample={style.sample} colours={sampleColours(look.palette)} />
              <span>
                <b>{style.name[language]}</b>
                <small>{style.description[language]}</small>
              </span>
              {kit.canManage ? (
                <form action={setBrandPhotoStyleAction}>
                  <Fields kit={kit} />
                  <input type="hidden" name="styleKey" value={style.key} />
                  <input type="hidden" name="on" value={style.on ? '0' : '1'} />
                  <SubmitButton
                    className="bsp-kit-switch"
                    role="switch"
                    aria-checked={style.on}
                    aria-label={style.name[language]}
                    disabled={last}
                    title={last ? t('bb.kit.lastStyle') : undefined}
                    data-testid={`kit-style-switch-${style.key}`}
                  >
                    <i aria-hidden="true" />
                    {t(style.on ? 'bb.kit.on' : 'bb.kit.off')}
                  </SubmitButton>
                </form>
              ) : (
                <small>{t(style.on ? 'bb.kit.on' : 'bb.kit.off')}</small>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ------------------------------------------------------------ image rules ---

export function KitRules({ rules, ...kit }: Kit & { readonly rules: readonly string[] }) {
  const t = useT();
  const headingId = useId();
  const [rule, setRule] = useState('');
  const full = rules.length >= IMAGE_RULES_MAX;
  return (
    <section className="bsp-card bsp-kit-s" aria-labelledby={headingId} data-testid="kit-rules">
      <Head id={headingId} title={t('bb.kit.rules')} hint={t('bb.kit.rulesHint')} />
      {rules.length > 0 ? (
        <ul className="bsp-kit-rules">
          {rules.map((entry) => (
            <li key={entry} data-testid="kit-rule">
              <span dir="auto">{entry}</span>
              {kit.canManage ? (
                <form action={removeBrandImageRuleAction}>
                  <Fields kit={kit} />
                  <input type="hidden" name="rule" value={entry} />
                  <SubmitButton
                    className="bsp-kit-x"
                    aria-label={t('bb.kit.ruleRemove').replace('{rule}', entry)}
                    data-testid="kit-rule-remove"
                  >
                    ×
                  </SubmitButton>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="bsp-lk-muted">{t('bb.kit.rulesEmpty')}</p>
      )}
      {kit.canManage ? (
        full ? (
          <p className="bsp-lk-muted" data-testid="kit-rules-full">
            {t('bb.kit.rulesFull').replace('{max}', String(IMAGE_RULES_MAX))}
          </p>
        ) : (
          <form
            action={addBrandImageRuleAction}
            className="bsp-kit-add"
            data-testid="kit-rule-form"
          >
            <Fields kit={kit} />
            <input
              className="bs-control"
              name="rule"
              dir="auto"
              required
              maxLength={IMAGE_RULE_MAX_LENGTH}
              value={rule}
              placeholder={t('bb.kit.rulePlaceholder')}
              aria-label={t('bb.kit.ruleNew')}
              onChange={(event) => setRule(event.target.value)}
              data-testid="kit-rule-input"
            />
            <SubmitButton
              className="bsp-btn bsp-sm bsp-sec"
              disabled={rule.trim() === ''}
              data-testid="kit-rule-add"
            >
              {t('bb.kit.add')}
            </SubmitButton>
          </form>
        )
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------- layouts ---

export function KitLayouts({ look, ...kit }: Kit & { readonly look: LookViewData }) {
  const t = useT();
  const headingId = useId();
  const language = kit.locale === 'ar' ? 'ar' : 'en';
  if (look.imageLayouts.length === 0) return null;
  return (
    <section className="bsp-card bsp-kit-s" aria-labelledby={headingId} data-testid="kit-layouts">
      <Head id={headingId} title={t('bb.kit.layouts')} hint={t('bb.kit.layoutsHint')} />
      <div className="bsp-kit-styles bsp-kit-layouts">
        {look.imageLayouts.map((layout) => {
          const inside = (
            <>
              <LayoutSample kind={layout.kind} colours={sampleColours(look.palette)} />
              <span>
                <b>{layout.name[language]}</b>
                <small>{layout.description[language]}</small>
              </span>
            </>
          );
          return kit.canGenerate ? (
            <Link
              key={layout.key}
              href={generateHref(kit, { mode: 'offer', layout: layout.key })}
              className="bsp-kit-style"
              data-testid={`kit-layout-${layout.key}`}
            >
              {inside}
            </Link>
          ) : (
            <div key={layout.key} className="bsp-kit-style">
              {inside}
            </div>
          );
        })}
      </div>
    </section>
  );
}
