'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckIcon, CloseIcon, PrototypeIcon } from '@brandspace/ui';
import type { SpaceMedia, SpacePicture, SpaceResult } from './types';
import { say, type Words } from './words';

/**
 * MY SPACE (D-632) — A PROJECT'S PICTURES, CHOSEN FROM MEDIA. Only which file is
 * kept: the picture itself stays in Media, and one that leaves Media leaves here.
 */

/** The server's number too; it refuses more whatever this says. */
const MAX_PICTURES = 12;

export type LoadMedia = (search: string, cursor: string | null) => Promise<SpaceResult<SpaceMedia>>;

export function Pictures({
  pictures,
  busy,
  t,
  onPick,
  onRemove,
}: {
  readonly pictures: readonly SpacePicture[];
  readonly busy: boolean;
  readonly t: Words;
  readonly onPick: () => void;
  readonly onRemove: (assetId: string) => Promise<boolean>;
}) {
  const pick = useRef<HTMLButtonElement | null>(null);
  return (
    <section className="bsp-ms-sect" aria-labelledby="my-space-project-pictures">
      <h3 id="my-space-project-pictures" className="bsp-lbl">
        {t['mySpace.pictures.title']}
      </h3>
      <ul className="bsp-ms-pics" data-testid="my-space-pictures">
        {pictures.map((picture) => (
          <li key={picture.assetId}>
            <img src={picture.url} alt={picture.name} />
            <button
              type="button"
              className="bsp-ms-ib"
              aria-label={say(t, 'mySpace.pictures.remove', { name: picture.name })}
              onClick={() => {
                // Its own button goes with it.
                void onRemove(picture.assetId).then((gone) => {
                  if (gone) pick.current?.focus();
                });
              }}
              disabled={busy}
            >
              <CloseIcon size={14} />
            </button>
          </li>
        ))}
        <li>
          <button
            ref={pick}
            type="button"
            className="bsp-ms-pic-add"
            onClick={onPick}
            data-testid="my-space-pick-pictures"
          >
            <PrototypeIcon glyph="plus" size={16} />
            {t['mySpace.pictures.choose']}
          </button>
        </li>
      </ul>
    </section>
  );
}

export function PicturePicker({
  chosen,
  onChosen,
  load,
  t,
}: {
  readonly chosen: readonly string[];
  readonly onChosen: (next: readonly string[]) => void;
  readonly load: LoadMedia;
  readonly t: Words;
}) {
  const [search, setSearch] = useState('');
  const [media, setMedia] = useState<SpaceMedia | 'failed' | null>(null);
  const [more, setMore] = useState(false);
  /** Which question the pictures on show answer; an older answer is dropped. */
  const asked = useRef(0);
  const ask = useRef(load);
  useEffect(() => {
    const mine = ++asked.current;
    const timer = window.setTimeout(
      () => {
        void ask.current(search, null).then(
          (result) => {
            if (asked.current === mine) setMedia(result.ok ? result.value : 'failed');
          },
          () => {
            if (asked.current === mine) setMedia('failed');
          },
        );
      },
      search === '' ? 0 : 250,
    );
    return () => window.clearTimeout(timer);
  }, [search]);
  const showMore = async (have: SpaceMedia) => {
    const mine = asked.current;
    setMore(true);
    const result = await ask.current(search, have.next).catch(() => null);
    setMore(false);
    if (asked.current !== mine) return;
    setMedia(
      result?.ok
        ? { pictures: [...have.pictures, ...result.value.pictures], next: result.value.next }
        : 'failed',
    );
  };

  return (
    <div className="bsp-ms-picker" data-testid="my-space-picker">
      <p className="bsp-ms-hint">{say(t, 'mySpace.pictures.first', { max: MAX_PICTURES })}</p>
      <input
        type="search"
        className="bs-control"
        value={search}
        maxLength={200}
        onChange={(event) => setSearch(event.target.value)}
        placeholder={t['mySpace.pictures.search']}
        aria-label={t['mySpace.pictures.search']}
        data-testid="my-space-pictures-search"
      />
      {media === null || media === 'failed' || media.pictures.length === 0 ? (
        <p className="bsp-ms-empty" role="status">
          {
            t[
              media === null
                ? 'mySpace.pictures.loading'
                : media === 'failed'
                  ? 'mySpace.error.failed'
                  : search
                    ? 'mySpace.pictures.noMatch'
                    : 'mySpace.pictures.none'
            ]
          }
        </p>
      ) : (
        <ul className="bsp-ms-pics" data-testid="my-space-picker-media">
          {media.pictures.map((picture) => {
            const place = chosen.indexOf(picture.assetId);
            const on = place >= 0;
            const full = !on && chosen.length >= MAX_PICTURES;
            return (
              <li key={picture.assetId}>
                <button
                  type="button"
                  className="bsp-ms-pic"
                  aria-pressed={on}
                  aria-label={picture.name}
                  title={picture.name}
                  aria-disabled={full}
                  onClick={() => {
                    if (full) return;
                    onChosen(
                      on
                        ? chosen.filter((id) => id !== picture.assetId)
                        : [...chosen, picture.assetId],
                    );
                  }}
                >
                  <img src={picture.url} alt="" loading="lazy" />
                  {on ? (
                    <span className="bsp-ms-pic-on" aria-hidden="true">
                      <CheckIcon size={14} />
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {media !== null && media !== 'failed' && media.next !== null ? (
        <button
          type="button"
          className="bsp-btn bsp-sm bsp-sec bsp-ms-add"
          disabled={more}
          onClick={() => void showMore(media)}
          data-testid="my-space-pictures-more"
        >
          {t['mySpace.pictures.more']}
        </button>
      ) : null}
    </div>
  );
}
