'use client';

import { useId, useState } from 'react';
import { logoColours, type ImageLayout, type PhotoStyleChoice } from '@brandspace/shared';
import type { UploadRules } from '../../../components/upload-rules';
import {
  UploadFileInput,
  UploadForm,
  UploadRulesLine,
  UploadStatus,
  UploadSubmitButton,
  uploadTexts,
} from '../../../components/upload-field';
import { Button, CONTROL_CLASS, Dialog, colorValues, visuallyHiddenStyle } from '@brandspace/ui';
import type { MessageKey } from '../../../i18n/messages';
import { inLanguage, useT } from '../../../i18n/words-context';
import {
  addBrandFontAction,
  attachBrandLogoAction,
  chooseBrandLogoAction,
  removeBrandFontAction,
  renameBrandFontAction,
  replaceBrandFontAction,
  saveBrandColoursAction,
  saveBrandTypographyAction,
  uploadBrandLogoAction,
} from './look-actions';
import { ColourPairs, KitLayouts, KitRules, KitStyles, KitTop } from './kit-cards';
import { MoreDisclosure } from '../../../components/more-disclosure';
import { PendingWatch } from '../../../components/pending-watch';
import { LogoAttach } from '../onboarding/logo-attach';
import { SubmitButton } from '../../../components/pending-submit';

/**
 * LOOK & VOICE: COLOURS, LOGO AND FONTS — as the prototype draws them
 * (`Main.dc.html` lines 869–876; Gate 2b of round 4).
 *
 * The logo on its two tiles with "Replace"; the colours as 52px swatches, each
 * a colour picker with its hex under it, × to remove and a dashed "+" to add;
 * the fonts as one card of two columns, one per language, each slot a row of
 * chips drawn in their own font, a sample in the chosen pair, and the brand's
 * uploaded fonts for that language under it.
 *
 * Left out, as the owner decided: the brand templates card. What the product
 * has and the prototype does not draw sits behind an existing affordance: the
 * logo picked from the Asset Library is behind the logo card's "⋯", and the
 * hex under a swatch stays typeable.
 *
 * EVERY CONTROL IS REAL OR ABSENT. Editing needs `brand.manage` (the E3
 * deviation); uploading also needs `assets.upload`, which the asset service
 * checks again on the server. A reader without them sees the values only.
 *
 * A font preview is drawn in the font itself, under its scoped name, with
 * synthetic bold and italic off. An uploaded font the reader cannot load shows
 * in the language's default, and says so.
 */

type Language = 'en' | 'ar';
type Role = 'heading' | 'body';

export interface LookViewData {
  readonly palette: readonly string[];
  readonly logo: { readonly assetId: string; readonly url: string | null } | null;
  /** Batch 7 PR C (2c) — the last upload, until it is the logo (`server/brand-fonts.ts`). */
  readonly logoPending: {
    readonly state: 'checking' | 'attach' | 'refused';
    readonly assetId: string | null;
    readonly message: string;
  } | null;
  /** PR 4 (D-635) — the logo for dark backgrounds, and which one the upload was for. */
  readonly darkLogo: { readonly assetId: string; readonly url: string | null } | null;
  readonly pendingSlot: 'main' | 'dark';
  readonly photoStyles: readonly (PhotoStyleChoice & { readonly on: boolean })[];
  readonly imageLayouts: readonly ImageLayout[];
  readonly brandImageRules: readonly string[];
  readonly logoOptions: readonly { readonly id: string; readonly name: string }[];
  readonly slots: Readonly<
    Record<
      Language,
      Readonly<
        Record<
          Role,
          {
            readonly value: string;
            readonly name: string;
            readonly cssFamily: string;
            readonly fellBack: boolean;
          }
        >
      >
    >
  >;
  readonly options: Readonly<
    Record<
      Language,
      readonly {
        readonly value: string;
        readonly label: string;
        readonly cssFamily: string;
        readonly uploaded: boolean;
      }[]
    >
  >;
  readonly fonts: readonly {
    readonly id: string;
    readonly language: Language;
    readonly displayName: string;
    readonly status: 'processing' | 'ready' | 'failed' | 'unavailable';
  }[];
  readonly maxPerLanguage: number;
  /** Batch 7 (A3): what a font or an image may be, from activated configuration. */
  readonly fontRules: UploadRules;
  readonly imageRules: UploadRules;
}

const LANGUAGES: readonly Language[] = ['en', 'ar'];
const ROLES: readonly Role[] = ['heading', 'body'];
const MAX_COLOURS = 12;

/** A native colour input takes only `#rrggbb`. */
function sixDigit(hex: string): string {
  const match = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(hex);
  if (match) return `#${match[1]}${match[1]}${match[2]}${match[2]}${match[3]}${match[3]}`;
  return /^#[0-9a-f]{6}$/i.test(hex) ? hex : colorValues.brandPurple;
}

const fallbackStack: Record<Language, string> = {
  en: "system-ui, 'Segoe UI', Roboto, Arial, sans-serif",
  ar: "system-ui, 'Segoe UI', Tahoma, Arial, sans-serif",
};

function family(cssFamily: string, language: Language): React.CSSProperties {
  return { fontFamily: `'${cssFamily}', ${fallbackStack[language]}`, fontSynthesis: 'none' };
}

/** A font's state as the prototype's pill tones. */
const FONT_PILL: Readonly<Record<LookViewData['fonts'][number]['status'], string>> = {
  ready: 'bsp-p-ok',
  processing: 'bsp-p-info',
  failed: 'bsp-p-bad',
  unavailable: 'bsp-p-neu',
};

export function LookCard({
  locale,
  brandId,
  look,
  canManage,
  canUpload,
  canGenerate,
  uploadRefusal = null,
}: {
  locale: string;
  brandId: string;
  look: LookViewData;
  canManage: boolean;
  canUpload: boolean;
  /** PR 4 — may open Generate (it spends credits). */
  canGenerate: boolean;
  /** Batch 7 (A3): why the last upload here was refused (`upload-logo`, `add-font`, `replace-font`). */
  uploadRefusal?: { readonly for: string; readonly message: string } | null;
}) {
  const t = useT();
  /*
   * THE BRAND KIT (PR 4, D-635): the approved demo's page, in its order — the
   * board, the logos and the colours side by side, the photo styles, then the
   * image rules and the layouts. The fonts keep their own card under the
   * colours: the demo draws none, and the product has them.
   */
  const kit = { locale, brandId, canManage, canGenerate };
  return (
    <div className="bsp-kit" role="group" data-testid="look-card" aria-label={t('bb.look.title')}>
      <KitTop {...kit} look={look} />
      <div className="bsp-kit-two">
        <section className="bsp-card bsp-kit-s" data-testid="look-logos">
          <div className="bsp-kit-h">
            <h3>{t('bb.look.logo')}</h3>
            <span>{t('bb.kit.logoHint')}</span>
          </div>
          <div className="bsp-kit-two">
            {(['main', 'dark'] as const).map((slot) => (
              <Logo
                key={slot}
                slot={slot}
                locale={locale}
                brandId={brandId}
                logo={slot === 'main' ? look.logo : look.darkLogo}
                pending={look.pendingSlot === slot ? look.logoPending : null}
                options={look.logoOptions}
                rules={look.imageRules}
                refusal={
                  uploadRefusal?.for === (slot === 'main' ? 'upload-logo' : 'upload-logo-dark')
                    ? uploadRefusal.message
                    : null
                }
                canManage={canManage}
                canUpload={canManage && canUpload}
              />
            ))}
          </div>
        </section>
        <Colours
          locale={locale}
          brandId={brandId}
          palette={look.palette}
          canManage={canManage}
          logoUrl={look.logo?.url ?? null}
        />
      </div>
      <KitStyles {...kit} look={look} />
      <Fonts
        locale={locale}
        brandId={brandId}
        look={look}
        refusal={
          uploadRefusal && !uploadRefusal.for.startsWith('upload-logo')
            ? uploadRefusal.message
            : null
        }
        canManage={canManage}
        canUpload={canManage && canUpload}
      />
      <div className="bsp-kit-two">
        <KitRules {...kit} rules={look.brandImageRules} />
        <KitLayouts {...kit} look={look} />
      </div>
    </div>
  );
}

function Hidden({ locale, brandId }: { locale: string; brandId: string }) {
  return (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="brandId" value={brandId} />
    </>
  );
}

/**
 * The prototype's file button: `label.btn.sm.sec` over a transparent file
 * input. Choosing a file shows what was chosen and the button that sends it —
 * nothing is uploaded on the pick alone.
 */
function FileButton({
  label,
  testId,
  ariaLabel,
  onPick,
}: {
  label: string;
  testId: string;
  ariaLabel: string;
  onPick: (name: string | null) => void;
}) {
  return (
    <label className="bsp-btn bsp-sm bsp-sec bsp-lk-file">
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
      </svg>
      {label}
      <UploadFileInput
        name="file"
        required
        aria-label={ariaLabel}
        data-testid={testId}
        onChosen={(file) => onPick(file?.name ?? null)}
      />
    </label>
  );
}

/* ------------------------------------------------------------------ colours */

function Colours({
  locale,
  brandId,
  palette,
  canManage,
  logoUrl = null,
}: {
  locale: string;
  brandId: string;
  palette: readonly string[];
  canManage: boolean;
  /** PR C — the logo the page shows, read for suggested colours. */
  logoUrl?: string | null;
}) {
  const t = useT();
  const [colours, setColours] = useState<string[]>([...palette]);
  // PR C — colours read from the logo's pixels, in this browser; offered only.
  const [suggested, setSuggested] = useState<string[] | null>(null);
  const suggestFromLogo = () => {
    if (!logoUrl) return;
    const image = new Image();
    image.onload = () => {
      const edge = 96;
      const canvas = document.createElement('canvas');
      canvas.width = edge;
      canvas.height = edge;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return setSuggested([]);
      const scale = Math.min(edge / image.naturalWidth, edge / image.naturalHeight) || 1;
      context.drawImage(image, 0, 0, image.naturalWidth * scale, image.naturalHeight * scale);
      try {
        const found = logoColours(context.getImageData(0, 0, edge, edge).data);
        setSuggested(found.filter((colour) => !colours.includes(colour)));
      } catch {
        setSuggested([]);
      }
    };
    image.onerror = () => setSuggested([]);
    image.src = logoUrl;
  };
  const headingId = useId();

  if (!canManage) {
    return (
      <section
        aria-labelledby={headingId}
        data-testid="look-colours"
        className="bsp-card bsp-kit-s"
      >
        <div className="bsp-kit-h">
          <h3 id={headingId}>{t('bb.look.colours')}</h3>
          <span>{t('bb.kit.coloursHint')}</span>
        </div>
        {palette.length === 0 ? (
          <p className="bsp-lk-muted">{t('bb.look.coloursEmpty')}</p>
        ) : (
          <ul className="bsp-lk-swatches">
            {palette.map((colour, index) => (
              <li key={colour} className="bsp-lk-sw" data-testid={`look-swatch-${colour}`}>
                <SwatchTile colour={colour} />
                <ColourRole index={index} />
                <span className="bsp-ltr bsp-lk-hex-t">{colour}</span>
              </li>
            ))}
          </ul>
        )}
        <ColourPairs palette={palette} />
      </section>
    );
  }

  const set = (index: number, value: string) =>
    setColours((current) => current.map((colour, i) => (i === index ? value : colour)));

  return (
    <section aria-labelledby={headingId} data-testid="look-colours" className="bsp-card bsp-kit-s">
      <div className="bsp-kit-h">
        <h3 id={headingId}>{t('bb.look.colours')}</h3>
        <span>{t('bb.kit.coloursHint')}</span>
      </div>
      <form action={saveBrandColoursAction} className="bsp-lk-form" data-testid="look-colours-form">
        <Hidden locale={locale} brandId={brandId} />
        {colours.length === 0 ? <p className="bsp-lk-muted">{t('bb.look.coloursEmpty')}</p> : null}
        {/*
          The swatches (`x.swatches`): a 52px tile that is the colour picker,
          the hex under it, and × at its corner; then the dashed "+".
        */}
        <ul className="bsp-lk-swatches">
          {colours.map((colour, index) => {
            const number = String(index + 1);
            return (
              <li key={index} className="bsp-lk-sw" data-testid={`look-colour-${index}`}>
                <label className="bsp-lk-sw-tile" style={{ background: sixDigit(colour) }}>
                  <input
                    type="color"
                    value={sixDigit(colour)}
                    onChange={(event) => set(index, event.target.value.toUpperCase())}
                    aria-label={t('bb.look.colourPicker').replace('{n}', number)}
                    data-testid={`look-colour-picker-${index}`}
                  />
                </label>
                <ColourRole index={index} />
                <input
                  className="bs-control bsp-ltr bsp-lk-hex"
                  name="colorPalette"
                  value={colour}
                  onChange={(event) => set(index, event.target.value.trim())}
                  aria-label={t('bb.look.colourHex').replace('{n}', number)}
                  dir="ltr"
                  maxLength={7}
                  data-testid={`look-colour-hex-${index}`}
                />
                <button
                  type="button"
                  className="bsp-lk-sw-x"
                  onClick={() => setColours((current) => current.filter((_, i) => i !== index))}
                  aria-label={t('bb.look.colourRemove').replace('{n}', number)}
                  data-testid={`look-colour-remove-${index}`}
                >
                  ×
                </button>
              </li>
            );
          })}
          {colours.length < MAX_COLOURS ? (
            <li className="bsp-lk-sw">
              <button
                type="button"
                className="bsp-lk-sw-add"
                onClick={() => setColours((current) => [...current, colorValues.brandPurple])}
                aria-label={t('bb.look.colourAdd')}
                data-testid="look-colour-add"
              >
                +
              </button>
            </li>
          ) : null}
        </ul>
        <ColourPairs palette={colours} />
        {/*
          PR C — COLOURS FROM THE LOGO. Read from its pixels in this browser and
          offered; they join the swatches above when added, and are saved only
          with Save. The look card's own buttons and swatches: nothing new.
        */}
        {logoUrl ? (
          <div className="bsp-lk-form" data-testid="look-from-logo">
            {suggested === null ? (
              <button
                type="button"
                className="bsp-btn bsp-sm bsp-lk-start"
                onClick={suggestFromLogo}
                data-testid="look-from-logo-suggest"
              >
                {t('bb.look.fromLogo')}
              </button>
            ) : suggested.length === 0 ? (
              <p className="bsp-lk-muted" data-testid="look-from-logo-none">
                {t('bb.look.fromLogoNone')}
              </p>
            ) : (
              <>
                <p className="bsp-lk-muted">{t('bb.look.fromLogoHint')}</p>
                <ul className="bsp-lk-swatches" data-testid="look-from-logo-colours">
                  {suggested.map((colour) => (
                    <li key={colour} className="bsp-lk-sw">
                      <SwatchTile colour={colour} />
                      <span className="bsp-ltr bsp-lk-hex-t">{colour}</span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="bsp-btn bsp-sm bsp-lk-start"
                  onClick={() => {
                    setColours((current) =>
                      [...current, ...suggested.filter((c) => !current.includes(c))].slice(
                        0,
                        MAX_COLOURS,
                      ),
                    );
                    setSuggested(null);
                  }}
                  data-testid="look-from-logo-add"
                >
                  {t('bb.look.fromLogoAdd')}
                </button>
              </>
            )}
          </div>
        ) : null}
        <SubmitButton
          className="bsp-btn bsp-sm bsp-pur bsp-lk-start"
          data-testid="look-colours-save"
        >
          {t('common.save')}
        </SubmitButton>
      </form>
    </section>
  );
}

/** PR 4 — a colour's role is its place: main, second, accent, then extra ones. */
function ColourRole({ index }: { readonly index: number }) {
  const t = useT();
  return (
    <b className="bsp-kit-role" data-testid={`look-colour-role-${index}`}>
      {t(
        index === 0
          ? 'creative.balance.main'
          : index === 1
            ? 'creative.balance.second'
            : index === 2
              ? 'creative.balance.accent'
              : 'bb.kit.extraColour',
      )}
    </b>
  );
}

/** A swatch shown, not edited: the saved palette, or a colour suggested from the logo. */
function SwatchTile({ colour }: { readonly colour: string }) {
  return <span aria-hidden="true" className="bsp-lk-sw-tile" style={{ background: colour }} />;
}

/* ------------------------------------------------------------------ logo */

function Logo({
  slot,
  locale,
  brandId,
  logo,
  pending,
  options,
  rules,
  refusal,
  canManage,
  canUpload,
}: {
  /** PR 4 (D-635) — the main logo, or the one for dark backgrounds. */
  slot: 'main' | 'dark';
  locale: string;
  brandId: string;
  logo: LookViewData['logo'];
  pending: LookViewData['logoPending'];
  options: LookViewData['logoOptions'];
  rules: UploadRules;
  refusal: string | null;
  canManage: boolean;
  canUpload: boolean;
}) {
  const t = useT();
  const headingId = useId();
  const pickId = useId();
  const [picked, setPicked] = useState<string | null>(null);
  // The main logo keeps the ids it has always had.
  const id = slot === 'main' ? 'look-logo' : 'look-logo-dark';
  const title = t(slot === 'main' ? 'bb.kit.logoMain' : 'bb.kit.logoDark');
  return (
    <section aria-labelledby={headingId} data-testid={id} className="bsp-kit-logo">
      <span className="bsp-lk-head">
        <h4 id={headingId} className="bsp-lbl bsp-bb-lc-t">
          {title}
        </h4>
        {canManage && options.length > 0 ? (
          /* The logo from the Asset Library, behind the card's "⋯". */
          <MoreDisclosure label={t('bb.look.logoFromLibrary')} testId={`${id}-more`} align="end">
            <form
              action={chooseBrandLogoAction}
              className="bsp-lk-form"
              data-testid={`${id}-choose`}
            >
              <Hidden locale={locale} brandId={brandId} />
              <input type="hidden" name="logoSlot" value={slot} />
              <label htmlFor={pickId} className="bsp-lbl">
                {t('bb.look.logoFromLibrary')}
              </label>
              <select
                id={pickId}
                name={slot === 'main' ? 'primaryLogoAssetId' : 'secondaryLogoAssetId'}
                className={CONTROL_CLASS}
                defaultValue={logo?.assetId ?? ''}
                data-testid={`${id}-select`}
              >
                <option value="">{t('bb.look.logoNone')}</option>
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
              <SubmitButton
                className="bsp-btn bsp-sm bsp-pur bsp-lk-start"
                data-testid={`${id}-choose-save`}
              >
                {t('common.save')}
              </SubmitButton>
            </form>
          </MoreDisclosure>
        ) : null}
      </span>
      {logo?.url ? (
        /* On the background it is for. */
        <span className={`bsp-kit-tile${slot === 'dark' ? ' bsp-kit-tile-d' : ''}`}>
          <img
            src={logo.url}
            alt={slot === 'main' ? t('bb.look.logoAlt') : t('bb.kit.logoDarkAlt')}
            data-testid={`${id}-image`}
          />
        </span>
      ) : pending ? null : (
        <p className="bsp-lk-muted" data-testid={`${id}-empty`}>
          {t(slot === 'main' ? 'bb.look.logoEmpty' : 'bb.kit.logoDarkEmpty')}
        </p>
      )}
      {pending ? (
        /*
          Batch 7 PR C (2c) — THE SLOT SAYS WHAT BECAME OF THE UPLOAD: being
          checked (the page re-reads itself), passed (attached at once, by the
          hidden form), or refused and why. Never a success over an empty slot.
        */
        <div
          className="bsp-lk-muted"
          role="status"
          data-testid={`${id}-state`}
          data-state={pending.state}
        >
          {pending.message}
          {pending.state === 'checking' && pending.assetId ? (
            <PendingWatch locale={locale} assets={[pending.assetId]} />
          ) : null}
          {pending.state === 'attach' && pending.assetId && canManage ? (
            <LogoAttach
              action={attachBrandLogoAction}
              locale={locale}
              brandId={brandId}
              assetId={pending.assetId}
              slot={slot}
            />
          ) : null}
        </div>
      ) : null}
      {canUpload ? (
        <UploadForm
          action={uploadBrandLogoAction}
          rules={rules}
          locale={locale}
          texts={uploadTexts(t)}
          className="bsp-lk-form"
          data-testid={`${id}-form`}
        >
          <Hidden locale={locale} brandId={brandId} />
          <input type="hidden" name="logoSlot" value={slot} />
          <FileButton
            label={t(logo ? 'bb.look.replace' : 'bb.kit.add')}
            testId={`${id}-file`}
            ariaLabel={`${t('bb.look.logoUpload')} · ${title}`}
            onPick={setPicked}
          />
          {picked ? (
            <span className="bsp-lk-picked">
              <span className="bsp-ltr bsp-lk-meta">{picked}</span>
              <UploadSubmitButton className="bsp-btn bsp-sm bsp-pur" data-testid={`${id}-submit`}>
                {t('bb.look.logoReplace')}
              </UploadSubmitButton>
            </span>
          ) : null}
          <UploadRulesLine className="bsp-lk-meta" />
          <UploadStatus
            testId={`${id}-status`}
            result={refusal ? { tone: 'error', message: refusal } : null}
          />
        </UploadForm>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ fonts */

function Fonts({
  locale,
  brandId,
  look,
  refusal,
  canManage,
  canUpload,
}: {
  locale: string;
  brandId: string;
  look: LookViewData;
  /** Batch 7 (A3): why the last font upload was refused. */
  refusal: string | null;
  canManage: boolean;
  canUpload: boolean;
}) {
  const t = useT();
  const headingId = useId();
  const formId = useId();
  const [chosen, setChosen] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      LANGUAGES.flatMap((language) =>
        ROLES.map((role) => [`${language}-${role}`, look.slots[language][role].value]),
      ),
    ),
  );

  /** What a slot draws in: the stored face while unchanged (its fallback, if any). */
  const drawn = (language: Language, role: Role): string => {
    const key = `${language}-${role}`;
    const slot = look.slots[language][role];
    if (chosen[key] === slot.value) return slot.cssFamily;
    return (
      look.options[language].find((entry) => entry.value === chosen[key])?.cssFamily ??
      slot.cssFamily
    );
  };

  return (
    <section aria-labelledby={headingId} data-testid="look-fonts" className="bsp-card bsp-bb-lc">
      <div className="bsp-kit-h">
        <h3 id={headingId}>{t('bb.look.fonts')}</h3>
      </div>
      {refusal ? (
        <span
          role="alert"
          className="bsp-up-status"
          data-tone="error"
          data-testid="look-fonts-refusal"
        >
          {refusal}
        </span>
      ) : null}
      {canManage ? (
        /*
         * The slots' form is empty and its controls point at it (`form=`), so
         * each language's own upload forms can sit in its column, as the
         * prototype draws them, without nesting one form in another.
         */
        <form id={formId} action={saveBrandTypographyAction} data-testid="look-fonts-form" hidden>
          <Hidden locale={locale} brandId={brandId} />
        </form>
      ) : null}
      <div className="bsp-lk-langs">
        {LANGUAGES.map((language) => (
          <div key={language} className="bsp-lk-lang">
            <b className="bsp-lk-lang-t">{t(`bb.look.language.${language}` as MessageKey)}</b>
            {ROLES.map((role) => {
              const key = `${language}-${role}`;
              const slot = look.slots[language][role];
              const label = t(`bb.look.slot.${language}.${role}` as MessageKey);
              return (
                <div key={key} className="bsp-lk-slot" data-testid={`look-slot-${key}`}>
                  <span className="bsp-lk-slot-l" id={`${headingId}-${key}`}>
                    {label}
                  </span>
                  {canManage ? (
                    <div
                      className="bsp-lk-chips"
                      role="radiogroup"
                      aria-labelledby={`${headingId}-${key}`}
                      data-testid={`look-slot-select-${key}`}
                    >
                      {look.options[language].map((entry) => (
                        <label
                          key={entry.value}
                          className="bsp-chip bsp-lk-chip"
                          style={family(entry.cssFamily, language)}
                        >
                          <input
                            type="radio"
                            form={formId}
                            name={`font-${language}-${role}`}
                            value={entry.value}
                            checked={chosen[key] === entry.value}
                            onChange={() =>
                              setChosen((current) => ({ ...current, [key]: entry.value }))
                            }
                            aria-label={
                              entry.uploaded
                                ? t('bb.look.uploadedOption').replace('{name}', entry.label)
                                : entry.label
                            }
                          />
                          {entry.label}
                          {entry.uploaded ? (
                            <span aria-hidden="true" className="bsp-lk-up">
                              ↑
                            </span>
                          ) : null}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <div className="bsp-lk-chips">
                      <span
                        className="bsp-chip bsp-lk-chip"
                        aria-pressed="true"
                        style={family(slot.cssFamily, language)}
                      >
                        {slot.name}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
            {/* The sample (`fr.sampleH` over `fr.sampleB`, `Main.dc.html` line 876). */}
            <div className="bsp-lk-sample" dir={language === 'ar' ? 'rtl' : 'ltr'} lang={language}>
              <span
                className="bsp-lk-sample-h"
                style={family(drawn(language, 'heading'), language)}
                data-testid={`look-slot-preview-${language}-heading`}
                data-font-family={drawn(language, 'heading')}
              >
                {inLanguage(language, 'bb.look.sample.heading')}
              </span>
              <span
                className="bsp-lk-sample-b"
                style={family(drawn(language, 'body'), language)}
                data-testid={`look-slot-preview-${language}-body`}
                data-font-family={drawn(language, 'body')}
              >
                {inLanguage(language, 'bb.look.sample.body')}
              </span>
            </div>
            {ROLES.map((role) => {
              const key = `${language}-${role}`;
              const slot = look.slots[language][role];
              return chosen[key] === slot.value && slot.fellBack ? (
                <span key={key} className="bsp-lk-meta" data-testid={`look-slot-fallback-${key}`}>
                  {t('bb.look.fallbackNote').replace('{font}', slot.name)}
                </span>
              ) : null;
            })}
            {canManage ? (
              <LanguageFonts
                locale={locale}
                brandId={brandId}
                language={language}
                look={look}
                canUpload={canUpload}
              />
            ) : null}
          </div>
        ))}
      </div>
      {canManage ? (
        <div className="bsp-lk-save">
          <button
            type="submit"
            form={formId}
            className="bsp-btn bsp-sm bsp-pur"
            data-testid="look-fonts-save"
          >
            {t('common.save')}
          </button>
          <span className="bsp-lk-note">{t('bb.look.fontsHint')}</span>
        </div>
      ) : (
        <span className="bsp-lk-note">{t('bb.look.fontsHint')}</span>
      )}
      {canManage ? (
        <span className="bsp-lk-note" data-testid="look-uploaded">
          {t('bb.look.uploadedHint').replace('{max}', String(look.maxPerLanguage))}
        </span>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ uploaded fonts */

function LanguageFonts({
  locale,
  brandId,
  language,
  look,
  canUpload,
}: {
  locale: string;
  brandId: string;
  language: Language;
  look: LookViewData;
  canUpload: boolean;
}) {
  const t = useT();
  const nameId = useId();
  const [picked, setPicked] = useState<string | null>(null);
  const fonts = look.fonts.filter((font) => font.language === language);
  const full = fonts.length >= look.maxPerLanguage;
  const languageName = t(`bb.look.language.${language}` as MessageKey);
  return (
    <div className="bsp-lk-yours" data-testid={`look-uploaded-${language}`}>
      {canUpload ? (
        full ? (
          <span className="bsp-lk-meta" data-testid={`look-uploaded-full-${language}`}>
            {t('bb.look.uploadedFull').replace('{max}', String(look.maxPerLanguage))}
          </span>
        ) : (
          <UploadForm
            action={addBrandFontAction}
            rules={look.fontRules}
            locale={locale}
            texts={uploadTexts(t)}
            className="bsp-lk-form"
            data-testid={`look-font-add-${language}`}
          >
            <Hidden locale={locale} brandId={brandId} />
            <input type="hidden" name="language" value={language} />
            <FileButton
              label={t('bb.look.fontAdd')}
              testId={`look-font-file-${language}`}
              ariaLabel={`${t('bb.look.fontAdd')} · ${languageName}`}
              onPick={setPicked}
            />
            {picked ? (
              <span className="bsp-lk-picked">
                <label htmlFor={nameId} style={visuallyHiddenStyle()}>
                  {t('bb.look.fontName')}
                </label>
                <input
                  id={nameId}
                  className={`${CONTROL_CLASS} bsp-lk-name`}
                  name="displayName"
                  maxLength={80}
                  placeholder={picked}
                  data-testid={`look-font-name-${language}`}
                />
                <UploadSubmitButton
                  className="bsp-btn bsp-sm bsp-pur"
                  data-testid={`look-font-add-submit-${language}`}
                >
                  {t('bb.look.fontAdd')}
                </UploadSubmitButton>
              </span>
            ) : null}
            <UploadRulesLine className="bsp-lk-meta" />
            <UploadStatus testId={`look-font-status-${language}`} />
          </UploadForm>
        )
      ) : null}
      {fonts.length === 0 ? (
        <span className="bsp-lk-meta" data-testid={`look-uploaded-empty-${language}`}>
          {t('bb.look.uploadedEmpty')}
        </span>
      ) : (
        <>
          <span className="bsp-lk-slot-l">{t('bb.look.uploaded')}</span>
          <ul className="bsp-lk-fonts">
            {fonts.map((font) => (
              <FontRow
                key={font.id}
                locale={locale}
                brandId={brandId}
                font={font}
                rules={look.fontRules}
                canUpload={canUpload}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function FontRow({
  locale,
  brandId,
  font,
  rules,
  canUpload,
}: {
  locale: string;
  brandId: string;
  font: LookViewData['fonts'][number];
  rules: UploadRules;
  canUpload: boolean;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const renameId = useId();
  const removeFormId = useId();
  return (
    /* An uploaded font (`fr.ups`, `Main.dc.html` line 876). */
    <li className="bsp-lk-font" data-testid={`look-font-${font.id}`} data-status={font.status}>
      <form action={renameBrandFontAction} className="bsp-lk-font-row">
        <Hidden locale={locale} brandId={brandId} />
        <input type="hidden" name="brandFontId" value={font.id} />
        <label htmlFor={renameId} style={visuallyHiddenStyle()}>
          {t('bb.look.fontName')}
        </label>
        <input
          // Keyed on the stored name: after a rename it re-mounts with it.
          key={font.displayName}
          id={renameId}
          className="bs-control bsp-lk-rename"
          name="displayName"
          dir="auto"
          defaultValue={font.displayName}
          maxLength={80}
          required
          data-testid={`look-font-rename-input-${font.id}`}
        />
        <SubmitButton
          className="bsp-btn bsp-sm bsp-ghost"
          data-testid={`look-font-rename-${font.id}`}
        >
          {t('bb.look.fontRename')}
        </SubmitButton>
        <span
          className={`bsp-pill ${FONT_PILL[font.status]}`}
          data-testid={`look-font-status-${font.id}`}
        >
          {t(`bb.look.status.${font.status}` as MessageKey)}
        </span>
      </form>
      <div className="bsp-lk-font-acts">
        {canUpload ? (
          <UploadForm
            action={replaceBrandFontAction}
            rules={rules}
            locale={locale}
            texts={uploadTexts(t)}
            className="bsp-lk-font-row"
          >
            <Hidden locale={locale} brandId={brandId} />
            <input type="hidden" name="brandFontId" value={font.id} />
            <FileButton
              label={t('bb.look.fontReplace')}
              testId={`look-font-replace-file-${font.id}`}
              ariaLabel={`${t('bb.look.fontReplace')} · ${font.displayName}`}
              onPick={setPicked}
            />
            {picked ? (
              <>
                <span className="bsp-ltr bsp-lk-meta">{picked}</span>
                <UploadSubmitButton
                  className="bsp-btn bsp-sm bsp-pur"
                  data-testid={`look-font-replace-${font.id}`}
                >
                  {t('bb.look.fontReplaceSend')}
                </UploadSubmitButton>
              </>
            ) : null}
            <UploadStatus testId={`look-font-replace-status-${font.id}`} />
          </UploadForm>
        ) : null}
        <button
          type="button"
          className="bsp-btn bsp-sm bsp-ghost bsp-lk-remove"
          onClick={() => setConfirming(true)}
          data-testid={`look-font-remove-${font.id}`}
        >
          {t('bb.look.fontRemove')}
        </button>
      </div>
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t('bb.look.fontRemoveTitle')}
        description={t('bb.look.fontRemoveBody').replace('{name}', font.displayName)}
        closeLabel={t('bb.detailClose')}
        testId={`look-font-remove-dialog-${font.id}`}
        footer={
          <>
            <Button variant="neutral" onClick={() => setConfirming(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="brand"
              type="submit"
              form={removeFormId}
              data-testid={`look-font-remove-confirm-${font.id}`}
            >
              {t('bb.look.fontRemove')}
            </Button>
          </>
        }
      >
        <form id={removeFormId} action={removeBrandFontAction}>
          <Hidden locale={locale} brandId={brandId} />
          <input type="hidden" name="brandFontId" value={font.id} />
        </form>
      </Dialog>
    </li>
  );
}
