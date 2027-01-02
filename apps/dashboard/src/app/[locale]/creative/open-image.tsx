'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { AssetMedia, Dialog } from '@brandspace/ui';
import { formatColourBalance } from '@brandspace/shared';
import type { MessageKey } from '../../../i18n/messages';
import { useT } from '../../../i18n/words-context';
import type { CreativeFormatOption, ImageShot } from './creative-studio-view';

/**
 * ONE IMAGE, OPEN (PR 4, D-635): the picture on its stage, what can be done
 * with it, and THE BRAND CHECK — only what was measured on this very image
 * (its colour balance, its logo, how readable its words are, its size). What
 * was not measured is not claimed: the image rules were sent, and nothing here
 * says they were followed.
 *
 * THE FRAME IS THE IMAGE'S OWN SHAPE (AC-28.2), never the form's.
 */

/** WCAG's 3:1 for large text and for a mark on its background. */
const READABLE = 3;

export function OpenImage({
  locale,
  shot,
  title,
  format,
  formats,
  busy,
  useHref,
  back,
  backKey,
  onAgain,
}: {
  readonly locale: string;
  readonly shot: ImageShot;
  readonly title: string;
  readonly format: CreativeFormatOption | null;
  readonly formats: readonly CreativeFormatOption[];
  readonly busy: boolean;
  readonly useHref: string;
  readonly back: (() => void) | null;
  readonly backKey: MessageKey;
  /** Another one like it, in its own size or the one named; null when it cannot be asked for. */
  readonly onAgain: ((format?: string) => void) | null;
}) {
  const t = useT();
  const [enlarged, setEnlarged] = useState(false);
  const { job } = shot;
  const src = shot.previewToken ? `/${locale}/assets/file/${shot.previewToken}` : null;
  return (
    <section className="bsp-gs-run">
      <div className="bsp-gs-run-h">
        {back ? (
          <button
            type="button"
            className="bsp-btn bsp-sm bsp-sec"
            onClick={back}
            data-testid="creative-back"
          >
            <span aria-hidden="true" className="bsp-gs-arrow">
              ←
            </span>{' '}
            {t(backKey)}
          </button>
        ) : null}
        <b>
          <bdi>{title || t('creative.result')}</bdi>
        </b>
      </div>
      <div className="bsp-card bsp-gs-open">
        <div className="bsp-gs-stage">
          <div
            className="bsp-gen-frame bsp-gs-frame"
            data-testid="creative-result-frame"
            data-format={job.formatKey}
            data-aspect={format?.aspect ?? '1:1'}
          >
            {src ? (
              /*
               * Owner, 2026-12-02 — A PRESS OPENS IT LARGER. A real button, so a
               * keyboard reaches it; the dialog traps focus, closes on Escape
               * and gives focus back here.
               */
              <button
                type="button"
                className="bsp-gen-open"
                aria-label={t('creative.enlarge')}
                aria-haspopup="dialog"
                onClick={() => setEnlarged(true)}
                data-testid="creative-image-open"
              >
                <AssetMedia src={src} alt={shot.name} fit="contain" testId="creative-image" />
              </button>
            ) : (
              /*
               * NO GRANT YET IS NOT NOTHING TO SAY (AC-28.3): the image is saved
               * and being checked, and the screen says so.
               */
              <p className="bsp-gen-scanning" data-testid="creative-scanning">
                {t('creative.scanning')}
              </p>
            )}
            {/* ALWAYS LABELLED: what a model made is told apart on the screen too. */}
            <span
              className="bsp-pill bsp-p-ai bsp-gen-badge"
              data-testid="creative-generated-badge"
            >
              {t('creative.generatedBadge')}
            </span>
          </div>
        </div>

        <div className="bsp-gs-panel">
          <div className="bsp-gs-f">
            <Link href={useHref} className="bsp-btn bsp-pur" data-testid="creative-use-in-content">
              {t('creative.useInContent')}
            </Link>
            {onAgain ? (
              <button
                type="button"
                className="bsp-btn bsp-sec"
                disabled={busy}
                // ANOTHER OF THIS ONE: the image's size, not the form's.
                onClick={() => onAgain()}
                data-testid="creative-regenerate"
              >
                {t('creative.regenerate')}
              </button>
            ) : null}
            <Link
              href={`/${locale}/assets?asset=${job.assetId ?? ''}`}
              className="bsp-gs-saved"
              data-testid="creative-open-library"
            >
              <span aria-hidden="true">✓</span> {t('creative.savedInMedia')}
            </Link>
          </div>
          <BrandCheckList shot={shot} format={format} />
          {onAgain ? (
            <div className="bsp-gen-adapt">
              <span className="bsp-gen-label">{t('creative.adapt')}</span>
              <span className="bsp-gen-hint">{t('creative.adaptHint')}</span>
              {/* A SECOND GENERATION, NOT A CROP (D-468 (c)), at the price shown. */}
              <div className="bsp-gen-adapt-row">
                {formats
                  .filter((entry) => entry.key !== job.formatKey)
                  .map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      className="bsp-chip bsp-gen-chip"
                      disabled={busy}
                      onClick={() => onAgain(entry.key)}
                      data-testid={`creative-adapt-${entry.key}`}
                    >
                      {entry.label}
                    </button>
                  ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {src ? (
        <Dialog
          open={enlarged}
          onClose={() => setEnlarged(false)}
          title={shot.name || title || t('creative.result')}
          closeLabel={t('common.close')}
          testId="creative-lightbox"
          wide
          footer={
            /* The same grant the picture is shown with; the file route serves it as a download. */
            <a
              href={src}
              download
              className="bsp-btn bsp-sm bsp-pur"
              data-testid="creative-download"
            >
              {t('assets.action.download')}
            </a>
          }
        >
          <img
            src={src}
            alt={shot.name}
            className="bsp-gen-lightbox"
            data-testid="creative-lightbox-image"
          />
        </Dialog>
      ) : null}
    </section>
  );
}

function BrandCheckList({
  shot,
  format,
}: {
  readonly shot: ImageShot;
  readonly format: CreativeFormatOption | null;
}) {
  const t = useT();
  const { job } = shot;
  const check = job.brandCheck ?? null;
  const lines: { readonly key: string; readonly ok: boolean; readonly text: ReactNode }[] = [];
  /* Asked for beside measured, as numbers: how close is near enough is not ours to say. */
  if (job.colourBalance && job.colourBalanceMeasured) {
    lines.push({
      key: 'colours',
      ok: true,
      text: (
        <span data-testid="creative-colour-balance-result">
          {t('creative.balance.result')
            .replace('{target}', formatColourBalance(job.colourBalance))
            .replace('{measured}', formatColourBalance(job.colourBalanceMeasured))}
        </span>
      ),
    });
  }
  if (check) {
    lines.push(
      check.logo
        ? {
            key: 'logo',
            ok: check.logo.contrast >= READABLE,
            text: t(
              check.logo.contrast >= READABLE ? 'creative.check.logo' : 'creative.check.faintLogo',
            ),
          }
        : { key: 'logo', ok: false, text: t('creative.check.noLogo') },
    );
    const words = [check.headlineContrast, check.badgeContrast].filter(
      (value): value is number => value !== null,
    );
    if (words.length > 0) {
      const readable = Math.min(...words) >= READABLE;
      lines.push({
        key: 'words',
        ok: readable,
        text: t(readable ? 'creative.check.readable' : 'creative.check.hardToRead'),
      });
    }
    lines.push({
      key: 'size',
      ok: true,
      text: (
        <>
          <bdi className="bsp-ltr">
            {check.width} × {check.height}
          </bdi>
          {format ? <> · {format.fits}</> : null}
        </>
      ),
    });
  }
  if (lines.length === 0) return null;
  return (
    <div className="bsp-gs-f" data-testid="creative-check">
      <span className="bsp-gen-label">{t('creative.check.title')}</span>
      <ul className="bsp-gs-checks">
        {lines.map((line) => (
          <li key={line.key} data-ok={line.ok} data-testid={`creative-check-${line.key}`}>
            <i aria-hidden="true">{line.ok ? '✓' : '!'}</i>
            <span>{line.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
