import Link from 'next/link';
import {
  CREDIT_SPENDING_PERMISSION,
  colourBalanceOf,
  fontFamilyValue,
  maySpendCredits,
} from '@brandspace/shared';
import {
  Card,
  StateMessage,
  colorTokens,
  radiusTokens,
  spacingTokens,
  typographyTokens,
  SegmentPill,
} from '@brandspace/ui';
import { writingFactsInAreas } from '@brandspace/brand-brain';
// PR B — the catalogue subpath: no image library is loaded by this page.
import {
  CREATIVE_DO_DONT_AREAS,
  CREATIVE_FORMATS,
  CREATIVE_KNOWLEDGE_AREAS,
  CREATIVE_KNOWLEDGE_LINES,
  CREATIVE_VOICE_AREAS,
  brandTypography,
} from '@brandspace/creative/catalogue';
import '@brandspace/ui/content-studio.css';
import { inWorkspace, requireWorkspacePage } from '../../../server/customer-context';
import { NoAccessPage } from '../../../components/no-access-page';
import { aiAvailableFor } from '../../../server/ai-availability';
import { brandContextFor, requiredBrand } from '../../../server/brand-context';
import { brandTypographyFor } from '../../../server/brand-fonts';
import { translator, type MessageKey } from '../../../i18n/messages';
import { WorkspaceShell } from '../../../components/workspace-shell';
import { CreativeStudioView, type CreativeStudioLabels } from './creative-studio-view';
import type { ColourBalanceSetup } from './colour-balance-row';
import { contentPolicy } from '../../../server/content-context';

import { EmptyAction } from '../../../components/empty-action';

export const dynamic = 'force-dynamic';

/**
 * THE AI CREATIVE STUDIO (D-195, AC-28).
 *
 * BRAND-SCOPED, AND IT ASKS RATHER THAN GUESSING (D-191). An image is generated
 * on ONE brand's identity — its palette, its description, its approved
 * knowledge — so a studio that picked a brand for the author would produce
 * something that looks like a brand they did not choose.
 *
 * THE SCREEN IS BUILT FROM THE DESIGN SYSTEM, NOT DRAWN (CLAUDE.md §4.2). The
 * approved demo carries a `DesignStudio` shell for a canvas editor, which this
 * is not: this is a brief, a format and a result. So it composes `Card`,
 * `Field` and the existing control tokens, the same way the Brand Profile
 * screen does, and introduces no new visual language.
 *
 * `assets.upload` GATES IT, matching the API route exactly, because a
 * generation writes a file into the library. A member who may only read the
 * library sees no entry and gets a 404 if they type the path.
 */
const FORMAT_KEYS: Readonly<Record<string, MessageKey>> = {
  square: 'creative.format.square',
  portrait: 'creative.format.portrait',
  story: 'creative.format.story',
  landscape: 'creative.format.landscape',
};

export default async function CreativeStudioPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  const query = await searchParams;
  const access = await requireWorkspacePage(locale, '/creative');
  const { messageLocale } = access.session;
  const t = translator(messageLocale);
  if (!access.allowed) return <NoAccessPage locale={locale} access={access} />;
  const { customer, workspace } = access.session;
  // Q18 — the Studio exists to spend credits on images, so it also needs
  // `copilot.use`; without it the member gets the same no-access screen,
  // naming that permission.
  if (!maySpendCredits(workspace.permissionKeys, 'assets.upload')) {
    return (
      <NoAccessPage
        locale={locale}
        access={{
          allowed: false,
          session: access.session,
          route: '/creative',
          permissionKey: CREDIT_SPENDING_PERMISSION,
        }}
      />
    );
  }

  const single = (key: string): string | undefined => {
    const value = query[key];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
  };

  const brandContext = await brandContextFor(workspace, '/creative', single('brand'));
  const brand = requiredBrand(brandContext);

  /*
   * D-301 (§26) — WHAT THE IMAGE WILL DRAW ON, shown before it is asked for:
   * the brand's own palette and type from its profile, and how many approved
   * identity / voice notes Brand Brain contributes — the same selection the
   * generation route reads, through the same grounding-layer call
   * (`writingFactsInAreas`: usable facts, the workspace's day, the brand's "Use
   * Brand Brain" switch; IDENTITY, TONE_OF_VOICE and DO_DONT (PR B), at most
   * six of each). Counted, never scored; nothing here is sent anywhere.
   */
  const identity = brand
    ? await inWorkspace(workspace.workspaceId, async ({ db }) => {
        const row = await db.brand.findFirst({
          where: { id: brand.id, deletedAt: null },
          select: { colorPalette: true, typography: true, colourBalance: true },
        });
        const counts = await Promise.all(
          [CREATIVE_KNOWLEDGE_AREAS, CREATIVE_VOICE_AREAS, CREATIVE_DO_DONT_AREAS].map(
            async (areas) =>
              (
                await writingFactsInAreas(db, {
                  brandId: brand.id,
                  areas,
                  maxItems: CREATIVE_KNOWLEDGE_LINES,
                })
              ).length,
          ),
        );
        const notes = counts.reduce((sum, count) => sum + count, 0);
        const strings = (value: unknown): string[] =>
          Array.isArray(value)
            ? value.filter((entry): entry is string => typeof entry === 'string')
            : [];
        return {
          palette: strings(row?.colorPalette).slice(0, 8),
          typography: brandTypography(row?.typography),
          notes,
          // 4b (D-627) — the brand's own colour balance, and the platform's settings.
          colourBalance: colourBalanceOf(row?.colourBalance ?? null),
          balancePolicy: (await contentPolicy(db)).colourBalance ?? null,
        };
      })
    : null;

  /*
   * PHASE 2C-2 — the four typography slots as THIS reader sees them, with the
   * @font-face rules for exactly those fonts (catalogue files from /fonts, an
   * uploaded font only through the authenticated font route and only for a
   * reader who may read it).
   */
  const fontView = brand
    ? await brandTypographyFor({ session: access.session, locale, brandId: brand.id })
    : null;
  const mayProfile = workspace.permissionKeys.includes('brand.read');

  /*
   * 4b (D-627) — THE COLOUR BALANCE ROW, only for a brand whose palette has
   * the three colours it balances (main, second, accent, in palette order).
   * The presets and the platform default are the activated `content`
   * settings; "Save as the brand's default" needs `brand.manage`, the
   * permission that edits the rest of the brand kit.
   */
  const [mainColour, secondColour, accentColour] = identity?.palette ?? [];
  const colourBalanceSetup: ColourBalanceSetup | null =
    identity?.balancePolicy &&
    mainColour !== undefined &&
    secondColour !== undefined &&
    accentColour !== undefined
      ? {
          palette: [mainColour, secondColour, accentColour],
          presets: identity.balancePolicy.presets,
          platformDefault: identity.balancePolicy.default,
          brandDefault: identity.colourBalance,
          mayEdit: workspace.permissionKeys.includes('brand.manage'),
        }
      : null;

  const labels: CreativeStudioLabels = {
    brief: t('creative.brief'),
    briefHint: t('creative.briefHint'),
    briefPlaceholder: t('creative.briefPlaceholder'),
    format: t('creative.format'),
    formatHint: t('creative.formatHint'),
    quality: t('creative.quality'),
    qualityHint: t('creative.qualityHint'),
    addLogo: t('editor.media.addLogo'),
    addLogoHint: t('editor.media.addLogoHint'),
    headline: t('editor.media.headline'),
    headlineHint: t('editor.media.headlineHint'),
    qualityLow: t('creative.qualityLow'),
    qualityMedium: t('creative.qualityMedium'),
    qualityHigh: t('creative.qualityHigh'),
    aiLimitDaily: t('ai.limit.daily'),
    aiLimitMonthly: t('ai.limit.monthly'),
    generate: t('creative.generate'),
    generating: t('creative.generating'),
    // PR 1 (D-597) — the image is a background job.
    leaveOk: t('editor.media.leaveOkStudio'),
    enlarge: t('creative.enlarge'),
    download: t('assets.action.download'),
    close: t('common.close'),
    stillWorking: t('editor.media.generateStale'),
    jobFailed: {
      generation_failed: t('creative.job.failed.generation_failed'),
      insufficient_credits: t('creative.job.failed.insufficient_credits'),
      limit_reached: t('creative.job.failed.limit_reached'),
      ai_paused: t('creative.job.failed.ai_paused'),
      busy: t('creative.job.failed.busy'),
      storage_full: t('creative.job.failed.storage_full'),
      not_found: t('creative.job.failed.not_found'),
      access_revoked: t('creative.job.failed.access_revoked'),
      stuck_timeout: t('creative.job.failed.stuck_timeout'),
      image_not_checked: t('creative.job.failed.image_not_checked'),
    },
    cost: t('creative.cost'),
    costUnit: t('creative.costUnit'),
    result: t('creative.result'),
    resultEmpty: t('creative.resultEmpty'),
    saved: t('creative.saved'),
    openInLibrary: t('creative.openInLibrary'),
    useInContent: t('creative.useInContent'),
    regenerate: t('creative.regenerate'),
    adapt: t('creative.adapt'),
    adaptHint: t('creative.adaptHint'),
    noLogoNotice: t('creative.noLogoNotice'),
    generatedBadge: t('creative.generatedBadge'),
    scanning: t('creative.scanning'),
    failed: t('creative.failed'),
    insufficientCredits: t('creative.insufficientCredits'),
    aiPaused: t('ai.paused'),
    usesBrand: brand ? t('creative.usesBrand').replace('{brand}', brand.name) : '',
    colourBalance: {
      title: t('creative.balance.title'),
      hint: t('creative.balance.hint'),
      presets: t('creative.balance.presets'),
      custom: t('creative.balance.custom'),
      recommended: t('creative.balance.recommended'),
      roles: {
        main: t('creative.balance.main'),
        second: t('creative.balance.second'),
        accent: t('creative.balance.accent'),
      },
      preview: t('creative.balance.preview'),
      save: t('creative.balance.save'),
      saved: brand ? t('creative.balance.saved').replace('{brand}', brand.name) : '',
      saveFailed: t('creative.balance.saveFailed'),
      saveDenied: t('creative.balance.saveDenied'),
    },
    colourBalanceResult: t('creative.balance.result'),
  };

  /*
   * WHAT THE IMAGE DRAWS ON — the product's card, opened from the prototype's
   * purple line ("Uses … colours and style from Brand Brain") rather than
   * standing under the form (review of #67).
   */
  const identityCard =
    brand && identity ? (
      <Card testId="creative-identity">
        <div style={{ display: 'grid', gap: spacingTokens.xs }}>
          <strong style={typographyTokens.bodySm}>
            {t('creative.identity.title').replace('{brand}', brand.name)}
          </strong>
          {identity.palette.length > 0 ? (
            <ul
              data-testid="creative-identity-palette"
              aria-label={t('assets.kit.palette')}
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: spacingTokens.xs,
                margin: 0,
                padding: 0,
                listStyle: 'none',
              }}
            >
              {identity.palette.map((colour) => (
                <li
                  key={colour}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 'var(--bsp-rem-0-25)',
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      inlineSize: 'var(--bsp-rem-1-25)',
                      blockSize: 'var(--bsp-rem-1-25)',
                      borderRadius: radiusTokens.full,
                      // The brand's OWN colour, as data — not a design literal.
                      background: colour,
                      border: `1px solid ${colorTokens.cardBorder}`,
                    }}
                  />
                  <span style={{ ...typographyTokens.caption, color: colorTokens.textMuted }}>
                    {colour}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {/*
                  PHASE 2C-2 (owner decision C) — THE FOUR TYPOGRAPHY SLOTS, each
                  a short sample drawn in its own font, independent of the
                  interface language: this card has no content language to
                  choose by, so it shows both. An uploaded font this reader
                  cannot load is drawn in the language's default.
                */}
          {fontView ? (
            <ul
              data-testid="creative-identity-fonts"
              style={{
                display: 'grid',
                gap: spacingTokens.xs,
                margin: 0,
                padding: 0,
                listStyle: 'none',
              }}
            >
              {(['en', 'ar'] as const).flatMap((language) =>
                (['heading', 'body'] as const).map((role) => {
                  const slot = fontView.resolved[language][role];
                  return (
                    <li
                      key={`${language}-${role}`}
                      data-testid={`creative-identity-font-${language}-${role}`}
                      data-font-family={slot.cssFamily}
                      style={{ display: 'grid', gap: 'var(--bsp-rem-0-125)' }}
                    >
                      <span style={{ ...typographyTokens.caption, color: colorTokens.textMuted }}>
                        {t(`bb.look.slot.${language}.${role}` as MessageKey)} · {slot.name}
                      </span>
                      <span
                        dir={language === 'ar' ? 'rtl' : 'ltr'}
                        lang={language}
                        style={{
                          fontFamily: fontFamilyValue(slot, language),
                          fontWeight: role === 'heading' ? 700 : 400,
                          fontSynthesis: 'none',
                          fontSize:
                            role === 'heading'
                              ? typographyTokens.h3.fontSize
                              : typographyTokens.bodySm.fontSize,
                          lineHeight: 1.4,
                        }}
                      >
                        {translator(language)(`bb.look.sample.${role}` as MessageKey)}
                      </span>
                    </li>
                  );
                }),
              )}
            </ul>
          ) : null}
          <span
            data-testid="creative-identity-summary"
            style={{ ...typographyTokens.caption, color: colorTokens.textSecondary }}
          >
            {[
              identity.typography.length > 0
                ? t('creative.identity.type').replace('{fonts}', identity.typography.join(' · '))
                : null,
              identity.notes > 0
                ? t('creative.identity.notes').replace('{count}', String(identity.notes))
                : t('creative.identity.noNotes'),
              identity.palette.length === 0 ? t('creative.identity.noPalette') : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          {mayProfile ? (
            <Link
              href={`/${locale}/settings/brand?brand=${brand.id}`}
              data-testid="creative-identity-profile"
              style={{ ...typographyTokens.caption, justifySelf: 'start' }}
            >
              {t('creative.identity.edit')}
            </Link>
          ) : null}
        </div>
      </Card>
    ) : null;

  return (
    <WorkspaceShell
      brandContext={brandContext}
      locale={locale}
      eyebrow={t('nav.group.create')}
      heading={t('assets.media.title')}
      description={t('assets.media.subtitle')}
      activePath="/assets"
      workspaceName={workspace.workspaceName}
      roleName={locale === 'ar' ? workspace.roleNameAr : workspace.roleNameEn}
      customerName={customer.name ?? customer.email}
      permissionKeys={workspace.permissionKeys}
    >
      {/*
        D-468 — THE MEDIA SCREEN'S GENERATE TAB. The Library / Generate switch
        is the prototype's; the Creative Studio is no longer its own rail item.
      */}
      <div className="bsp-med-top bsp-gen-top">
        <nav className="bsp-seg" aria-label={t('assets.media.tabs')} data-testid="media-tabs">
          <SegmentPill selector='[aria-current="page"]' />
          {workspace.permissionKeys.includes('assets.read') ? (
            <Link href={`/${locale}/assets`}>{t('assets.media.library')}</Link>
          ) : null}
          <Link href={`/${locale}/creative`} aria-current="page" data-testid="media-tab-generate">
            {t('assets.media.generate')}
          </Link>
        </nav>
        {/* The prototype keeps Upload on both tabs: the library's own upload. */}
        {workspace.permissionKeys.includes('assets.upload') &&
        workspace.permissionKeys.includes('assets.read') ? (
          <span className="bsp-med-acts">
            <Link
              href={`/${locale}/assets?upload=1`}
              className="bsp-btn bsp-sm bsp-sec"
              data-testid="creative-upload"
            >
              {t('assets.media.upload')}
            </Link>
          </span>
        ) : null}
      </div>
      {/* PR F (b), Q9: opened directly while no image model can run — the one line. */}
      {!(await aiAvailableFor('image.generate')) ? (
        <StateMessage kind="empty" title={t('ai.unavailable')} testId="ai-unavailable" />
      ) : brand === null ? (
        <StateMessage
          kind="empty"
          title={
            brandContext.resolution.kind === 'empty'
              ? t('brand.emptyTitle')
              : t('creative.noBrandTitle')
          }
          description={
            brandContext.resolution.kind === 'empty'
              ? t('brand.emptyBody')
              : t('creative.noBrandBody')
          }
          testId="creative-no-brand"
          action={
            brandContext.resolution.kind === 'empty' &&
            workspace.permissionKeys.includes('brand.manage') ? (
              <EmptyAction
                href={`/${locale}/brand-brain`}
                label={t('bb.createBrand')}
                testId="no-brand-create"
              />
            ) : undefined
          }
        />
      ) : (
        <>
          {fontView?.css ? (
            <style
              data-testid="creative-identity-font-faces"
              dangerouslySetInnerHTML={{ __html: fontView.css }}
            />
          ) : null}
          <CreativeStudioView
            locale={locale}
            brandId={brand.id}
            formats={CREATIVE_FORMATS.map((format) => ({
              key: format.key,
              label: t(FORMAT_KEYS[format.key] ?? 'creative.format.square'),
              size: format.size,
              aspect: format.aspect,
            }))}
            labels={labels}
            initialResult={null}
            identity={identityCard}
            colourBalance={colourBalanceSetup}
          />
        </>
      )}
    </WorkspaceShell>
  );
}
